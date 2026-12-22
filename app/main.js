'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Notification, globalShortcut, dialog, clipboard, Menu, safeStorage, screen } = require('electron');
const path = require('path'), fs = require('fs');
const Core = require('./lib/core.js'), makeApi = require('./lib/api.js'), makeStore = require('./lib/store.js'), keepLogin = require('./lib/login.js');

if (process.platform === 'win32') app.setAppUserModelId(process.execPath);
const VERSION = require('./package.json').version, Boot = globalThis.__tfBoot, Up = require('./lib/updates.js');

/* ---------- nothing may take the app down, and nothing is hidden: problems go in a log you can read in Settings ---------- */
const problems = []; const NET = /net::|ERR_|ECONN|ENOTFOUND|ETIMEDOUT|EPIPE|abort|terminated|socket/i;
function report(where, e) {
  const text = String(e?.stack || e).slice(0, 1200); if (NET.test(String(e?.message || e))) return; const same = problems.find(p => p.where === where && p.text === text); if (same) same.n++; else { problems.unshift({ at: Date.now(), where, text, n: 1, v: VERSION }); problems.length = Math.min(problems.length, 60); }
  try { store?.set('problems', problems); } catch {} emit('problems', problems);
}
if (Boot?.fail) { process.off('uncaughtException', Boot.fail); process.off('unhandledRejection', Boot.fail); }
process.on('uncaughtException', e => report('App', e)); process.on('unhandledRejection', e => report('App (background)', e));
const alive = () => win && !win.isDestroyed(), paneAlive = () => pane && pane.webContents && !pane.webContents.isDestroyed();
const every = (ms, f) => setInterval(() => { if (!quitting && alive()) try { f(); } catch (e) { report('Timer', e); } }, ms);
let login, win, pane, paneOn = false, store, api, rbx, db = { items: {}, alias: {} }, me = null, quitting = false, pick = null;
const S = { itemsAt: 0, adsAt: 0, inv: null, trades: {}, ads: new Map(), hits: [], adStats: { seen: 0, last: 0 } };
const DEF = { ...Core.DEFAULTS, radar: true, notify: true, notifyTrades: true, notifyAds: true, notifyValues: true, adMinPct: 3, adMinValue: 0, username: '', userId: null, effects: 'full', updateRepo: 'flapjack2786-design/tradefloor', autoUpdate: true, hotkey: 'CommandOrControl+Shift+Y' };
const cfg = () => { const s = store.get('settings', {}); return { ...DEF, ...s, demandAdj: { ...DEF.demandAdj, ...s.demandAdj }, trendAdj: { ...DEF.trendAdj, ...s.trendAdj }, ranges: { ...DEF.ranges, ...s.ranges } }; };
const emit = (ch, d) => { try { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('ev', ch, d); } catch {} };
const myId = () => me?.id || cfg().userId || null;
const locked = () => store.get('locked', {}), watch = () => store.get('watch', {});
const fmt = n => Math.round(n).toLocaleString('en-US');

function notify(title, body, go) {
  if (!cfg().notify || !Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(__dirname, 'assets', 'icon.png') });
  n.on('click', () => { show(); emit('go', go); }); n.show();
}
function show() { if (!alive()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

/* ---------- live data ---------- */
async function loadItems() {
  const raw = await api.items(), next = Core.parseItems(...raw); if (Object.keys(next.items).length < 5) throw new Error("Rolimon's sent an empty value list.");
  const ch = Object.keys(db.items).length ? Core.valueChanges(db, next) : []; db = next; S.itemsAt = Date.now(); S.index = null; store.set('items', { at: S.itemsAt, raw });
  if (ch.length) {
    const now = Date.now(), rows = ch.map(c => ({ ...c, t: now })); store.set('changes', rows.concat(store.get('changes', [])).slice(0, 1500));
    const own = new Set((S.inv?.copies || []).map(c => c.id)), mine = rows.filter(c => own.has(c.id) || watch()[c.id]);
    if (cfg().notifyValues && mine.length) { const c = mine[0], i = db.items[c.id]; notify(i.name + (c.field === 'value' ? (c.to > c.from ? ' went up' : ' went down') : c.field === 'projected' ? ' is now projected' : ' changed demand'), c.field === 'value' ? fmt(c.from) + ' to ' + fmt(c.to) + (mine.length > 1 ? ', plus ' + (mine.length - 1) + ' more changes' : '') : 'Open to see it.', { view: 'item', id: c.id }); }
    checkOutbound();
  }
  emit('items', pub()); return pub();
}
const pub = () => ({ items: db.items, at: S.itemsAt });

async function loadInventory(uid, own) {
  const r = await api.inventory(uid);
  if (r.playerPrivacyEnabled) throw new Error('This inventory is private, so nobody can see the items.');
  const holds = new Set((Array.isArray(r.holds) ? r.holds : Object.values(r.holds || {})).flat().map(String)), copies = [];
  for (const id in r.playerAssets || {}) for (const u of r.playerAssets[id]) copies.push({ id: db.alias[id] || id, uaid: String(u), hold: holds.has(String(u)) });
  const inv = { uid: +uid, copies, premium: r.premium, lastOnline: r.lastOnline, scanned: r.chartNominalScanTime ? r.chartNominalScanTime * 1000 : null, at: Date.now() };
  if (own) { S.inv = inv; S.index = null; store.set('inv', inv); snapshot(); emit('inv', inv); }
  return inv;
}
function snapshot() {
  if (!S.inv || !S.itemsAt) return; const s = Core.side(db, { items: S.inv.copies }, cfg()), h = store.get('worth', []), day = new Date().toLocaleDateString('en-CA'), row = { day, t: Date.now(), value: s.value, rap: s.rap, n: s.n, uid: S.inv.uid };
  const k = h.findIndex(x => x.day === day && x.uid === row.uid); if (k >= 0) h[k] = row; else h.push(row); store.set('worth', h.slice(-1500));
}

async function checkMe() {
  try { const r = await api.me(); me = { id: r.id, name: r.name, display: r.displayName }; } catch (e) { if (e.status === 401) me = null; else throw e; }
  emit('me', me); return me;
}

/* ---------- trades ---------- */
async function detail(row, type) {
  const cache = store.get('details', {}), hit = cache[row.id];
  if (hit && hit.me === me.id) return { ...hit.t, status: row.status, created: row.created || hit.t.created, expires: row.expiration || hit.t.expires };
  const t = Core.normTrade(db, await api.trade(row.id), me.id, row.status); t.id = row.id; t.created ||= row.created; t.expires ||= row.expiration;
  cache[row.id] = { me: me.id, t, at: Date.now() }; const k = Object.keys(cache); if (k.length > 900) k.sort((a, b) => cache[a].at - cache[b].at).slice(0, 200).forEach(x => delete cache[x]);
  store.set('details', cache); return t;
}
async function loadTrades(type, cursor) {
  if (!me) { await checkMe(); if (!me) throw new Error('Sign in to Roblox to see your trades.'); }
  const who = me.id, r = await api.trades(type, cursor), list = cursor ? (S.trades[type]?.list || []) : [];
  for (const row of r.data || []) {
    if (!me || me.id !== who) throw new Error('Account changed.');
    try { list.push(await detail(row, type)); } catch (e) { if (e.status === 401) throw e; list.push({ id: row.id, created: row.created, status: row.status, partner: { id: row.user?.id, name: row.user?.name || 'Unknown', display: row.user?.displayName || 'Unknown' }, error: e.message, give: { items: [], robux: 0 }, get: { items: [], robux: 0 } }); }
    emit('trades', { type, list: [...list], loading: true });
  }
  S.trades[type] = { list, next: r.nextPageCursor || null, at: Date.now() }; if (type === 'Completed') record(list);
  emit('trades', { type, ...S.trades[type], loading: false }); return S.trades[type];
}
function record(list) {
  const L = store.get('ledger', []), have = new Set(L.map(x => x.id)), first = !store.get('ledgerOn', 0); let fresh = 0; if (first) store.set('ledgerOn', Date.now());
  for (const t of list) { if (t.error || have.has(t.id)) continue; const e = Core.evaluate(db, t.give, t.get, cfg()), seen = store.get('details', {})[t.id]?.at || 0, late = first || Date.now() - seen > 864e5 || Date.now() - Date.parse(t.created) > 7 * 864e5;
    L.push({ id: t.id, me: me.id, ts: Date.parse(t.created) || Date.now(), partner: t.partner, give: t.give, get: t.get, gave: e.give.value, got: e.get.value, gaveRap: e.give.rap, gotRap: e.get.rap, approx: late || e.verdict === 'check' }); fresh++; }
  if (fresh) { L.sort((a, b) => b.ts - a.ts); store.set('ledger', L); emit('ledger', L); }
  return fresh;
}
let seenIn = null;
async function pollTrades() {
  if (!me) return; const n = await api.inboundCount(); const cur = S.trades.Inbound;
  if (cur && n === S.inCount && Date.now() - cur.at < 150000) return; S.inCount = n; emit('count', n);
  const { list } = await loadTrades('Inbound'), ids = new Set(list.map(t => t.id));
  if (seenIn) { const add = list.filter(t => !seenIn.has(t.id) && !t.error);
    if (add.length && cfg().notifyTrades) { const t = add[0], e = Core.evaluate(db, t.give, t.get, cfg()), w = { win: 'Win', fair: 'Fair', loss: 'Loss', check: 'Check by hand', empty: 'New trade' }[e.verdict]; notify(w + ': ' + t.partner.display + ' sent a trade', fmt(e.give.value) + ' for ' + fmt(e.get.value) + ' (' + (e.pct >= 0 ? '+' : '') + e.pct.toFixed(1) + '%)' + (add.length > 1 ? ', and ' + (add.length - 1) + ' more' : ''), { view: 'trades', id: t.id }); } }
  seenIn = ids;
}
const warned = new Set();
function checkOutbound() {
  for (const t of S.trades.Outbound?.list || []) { if (t.error || warned.has(t.id)) continue; const e = Core.evaluate(db, t.give, t.get, cfg()); if (e.verdict === 'loss') { warned.add(t.id); if (cfg().notifyTrades) notify('A trade you sent is now a loss', 'To ' + t.partner.display + ': ' + e.pct.toFixed(1) + '%. Cancel it if you no longer want it.', { view: 'trades', type: 'Outbound', id: t.id }); } }
}

/* ---------- ad radar ---------- */
function matchAll(ads) {
  const mine = S.inv?.copies || [], c = cfg(), o = { watch: watch(), locked: locked(), cfg: c }; if (!S.index) S.index = Core.buildIndex(Core.pool(db, mine, o.locked)); o.index = S.index;
  return ads.filter(a => a.uid !== myId()).map(a => Core.matchAd(db, a, mine, o)).filter(Boolean);
}
const alerted = new Set();
async function pollAds() {
  if (!cfg().radar || !S.itemsAt) return; const raw = (await api.ads()).map(Core.parseAd), first = !S.ads.size, fresh = raw.filter(a => !S.ads.has(a.id));
  for (const a of raw) S.ads.set(a.id, a); const old = Date.now() - 45 * 60000; for (const [k, a] of S.ads) if (a.ts < old) S.ads.delete(k);
  S.adStats = { seen: S.ads.size, last: Date.now() }; const hits = matchAll(fresh); S.hits = hits.concat(S.hits).filter(h => h.ad.ts >= old).sort((a, b) => b.ad.ts - a.ad.ts).slice(0, 600);
  emit('ads', { hits: S.hits, ...S.adStats });
  if (!first && cfg().notifyAds) { const c = cfg(), g = hits.filter(h => (h.kind === 'exact' && h.ev.adjPct >= c.adMinPct && h.ev.verdict === 'win' && h.ev.get.value >= c.adMinValue || h.watched.length) && !alerted.has(h.ad.uid + ':' + h.ad.offer.items)).sort((a, b) => b.ev.adjPct - a.ev.adjPct);
    for (const h of g) alerted.add(h.ad.uid + ':' + h.ad.offer.items);
    if (g.length) { const h = g[0]; notify(h.kind === 'exact' ? h.ad.name + ' wants your item' : h.ad.name + ' is offering ' + db.items[h.watched[0]]?.name, h.kind === 'exact' ? '+' + h.ev.pct.toFixed(1) + '% value for you' + (g.length > 1 ? ', and ' + (g.length - 1) + ' more matches' : '') : 'It is on your watchlist.', { view: 'radar', id: h.ad.id }); } }
}
function rematch() { if (!S.itemsAt) return; S.index = null; S.hits = matchAll([...S.ads.values()]).sort((a, b) => b.ad.ts - a.ad.ts).slice(0, 600); emit('ads', { hits: S.hits, ...S.adStats }); }

/* ---------- prices ---------- */
async function prices(ids) {
  const P = store.get('prices', {}), list = [...new Set(ids)].map(i => db.items[i]).filter(Boolean);
  for (let k = 0; k < list.length; k += 120) {
    const part = list.slice(k, k + 120), r = await api.prices(part), by = {}; for (const x of r) by[(x.itemType === 'Bundle' || x.itemType === 2 ? 'b' : 'a') + x.id] = x;
    for (const i of part) { const x = by[i.type === 'Bundle' || i.bundleId ? 'b' + i.bundleId : 'a' + i.id]; if (x) P[i.id] = { p: x.lowestResalePrice > 0 ? x.lowestResalePrice : null, t: Date.now() }; }
    store.set('prices', P); emit('prices', { prices: P, done: Math.min(k + 120, list.length), total: list.length });
  }
  return P;
}
const hitPrice = {};
async function pollWatch() {
  const w = watch(), ids = Object.keys(w).filter(i => w[i].target > 0); if (!ids.length) return; const P = await prices(ids);
  for (const id of ids) { const p = P[id]?.p; if (p && p <= w[id].target) { if (hitPrice[id] !== p) { hitPrice[id] = p; notify(db.items[id].name + ' hit your price', 'Listed at ' + fmt(p) + '. Your target is ' + fmt(w[id].target) + '.', { view: 'item', id }); } } else delete hitPrice[id]; }
}

const pages = new Map();
async function itemPage(id) {
  const c = pages.get(id); if (c && Date.now() - c.at < 30 * 60000) return c; const i = db.items[id]; if (!i) throw new Error('Unknown item.');
  const r = await api.itemPage(i.type === 'Bundle' ? i.bundleId : i.id, i.type === 'Bundle'), h = r.history || {}, ts = h.timestamp || h.timestamps || h.time || [], rap = h.rap || [], best = h.best_price || h.price || [], pts = [], step = Math.max(1, Math.floor(ts.length / 400));
  for (let k = 0; k < ts.length; k += step) pts.push([ts[k] * (ts[k] < 1e11 ? 1000 : 1), rap[k] || null, best[k] || null]);
  const sd = r.sales || {}, cut = Date.now() / 1000 - 30 * 86400, sold = (sd.timestamp || []).reduce((t, x, k) => x >= cut ? t + (sd.sales_volume?.[k] || 0) : t, 0);
  const o = r.owners || {}, ms = v => v ? v * (v < 1e11 ? 1000 : 1) : 0, owners = (o.owner_ids || []).map((u, k) => ({ id: u, name: o.owner_names?.[k] || String(u), since: ms(o.bc_updated?.[k]), online: ms(o.bc_last_online?.[k]) })).sort((a, b) => b.online - a.online).slice(0, 150);
  const out = { at: Date.now(), points: pts, owners, perDay: sd.timestamp ? sold / 30 : null, ok: !!(pts.length || owners.length) }; pages.set(id, out); if (pages.size > 60) pages.delete(pages.keys().next().value); return out;
}
async function thumbs(ids) {
  const T = store.get('thumbs', {}), now = Date.now(), need = [...new Set(ids)].filter(i => db.items[i] && !(T[i] && now - T[i][1] < 14 * 864e5));
  for (const bundle of [false, true]) { const g = need.filter(i => !!(db.items[i].bundleId) === bundle), key = i => bundle ? db.items[i].bundleId : i;
    for (let k = 0; k < g.length; k += 100) { const part = g.slice(k, k + 100), r = await api.thumbs(part.map(key), bundle).catch(() => []), by = Object.fromEntries(r.map(x => [x.targetId, x])); for (const i of part) { const x = by[key(i)]; if (x?.state === 'Completed') T[i] = [x.imageUrl, now]; } } }
  store.set('thumbs', T); return Object.fromEntries(ids.filter(i => T[i]).map(i => [i, T[i][0]]));
}

/* ---------- Roblox pane: the real website, docked inside the app ---------- */
const okHost = u => { try { const h = new URL(u); return h.protocol === 'https:' && /(^|\.)(roblox|rolimons)\.com$/.test(h.hostname); } catch { return false; } };
function makePane() {
  if (pane) return; pane = new WebContentsView({ webPreferences: { session: rbx, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } }); const w = pane.webContents;
  w.setWindowOpenHandler(({ url }) => { if (okHost(url)) w.loadURL(url); else if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.on('will-navigate', (e, url) => { if (!okHost(url)) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  const nav = () => paneAlive() && emit('pane', { open: paneOn, url: w.getURL(), loading: w.isLoading() });
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) w.on(ev, nav);
  w.on('did-navigate', (_, u) => { if (/roblox\.com\/(home|discover)/.test(u) || (!me && /roblox\.com/.test(u) && !/login/.test(u))) setTimeout(afterLogin, 900); });
  w.on('did-stop-loading', mark); w.on('did-fail-load', (_, code, d, u, main) => { if (main && code !== -3) emit('pane', { open: paneOn, url: u, error: "This page didn't load. Check your internet, then reload." }); });
}
/* Outlines the items you planned on Roblox's own trade page. It only draws; it never clicks. */
function mark() {
  if (!paneAlive() || !pick || !/^https:\/\/www\.roblox\.com\//.test(pane.webContents.getURL())) return;
  const sel = pick.ids.map(i => db.items[i]).filter(Boolean).flatMap(i => [`a[href*="/catalog/${i.id}/"]`, `a[href$="/catalog/${i.id}"]`, ...(i.bundleId ? [`a[href*="/bundles/${i.bundleId}"]`] : [])]), who = pick.user ? `.trade-row a[href*="/users/${+pick.user}/"]` : '';
  pane.webContents.executeJavaScriptInIsolatedWorld(991, [{ code: `(()=>{const S=${JSON.stringify(sel.join(','))},U=${JSON.stringify(who)};let st=document.getElementById('tf-mark');if(!st){st=document.createElement('style');st.id='tf-mark';st.textContent='.tf-mark{outline:3px solid #F2C14E!important;outline-offset:2px;border-radius:6px}';document.head.append(st)}const go=()=>{document.querySelectorAll('.tf-mark').forEach(e=>e.classList.remove('tf-mark'));if(S)document.querySelectorAll(S).forEach(a=>(a.closest('li,.trade-item-card,.item-card,.item-card-container')||a).classList.add('tf-mark'));if(U)document.querySelectorAll(U).forEach(a=>a.closest('.trade-row').classList.add('tf-mark'))};clearInterval(window.__tf);window.__tf=setInterval(go,700);go()})()` }]).catch(() => {});
}
async function afterLogin() { const was = me?.id; await checkMe().catch(() => {}); if (me && me.id !== was) { const s = store.get('settings', {}); store.set('settings', { ...s, userId: me.id, username: me.name }); S.trades = {}; seenIn = null; emit('settings', cfg()); await loadInventory(me.id, true).then(rematch).catch(e => emit('toast', e.message)); run('trades'); run('done'); } }
function openPane(url, p) {
  if (!okHost(url)) throw new Error('That page is not on Roblox or Rolimon\'s.'); makePane(); pick = p || null;
  if (!paneOn) { win.contentView.addChildView(pane); paneOn = true; } pane.webContents.loadURL(url).catch(() => {}); emit('pane', { open: true, url, loading: true });
}
function closePane() { if (paneOn && alive()) { win.contentView.removeChildView(pane); paneOn = false; pick = null; if (paneAlive()) pane.webContents.loadURL('about:blank').catch(() => {}); } emit('pane', { open: false }); }

/* ---------- updates: download quietly, swap in when you are not using the app ---------- */
let upd = { state: 'idle' };
const setUpd = u => { upd = { ...u, at: Date.now() }; emit('update', upd); return upd; };
async function getFile(url) {
  const f = globalThis.__tfUpFetch || ((u, o) => session.defaultSession.fetch(u, { ...o, credentials: 'omit', cache: 'no-store' })), stop = new AbortController(), t = setTimeout(() => stop.abort(), 60000);
  try { const r = await f(url, { signal: stop.signal }); if (r.status === 404) throw new Error('No update list found there. Check the name, and that the repo is public.'); if (!r.ok) throw new Error('GitHub answered with error ' + r.status + '.'); return Buffer.from(await r.arrayBuffer()); }
  catch (e) { throw /GitHub|update list/.test(e.message) ? e : new Error("Couldn't reach GitHub to check for updates."); } finally { clearTimeout(t); }
}
let checking = null;
function checkUpdate(manual) {
  const c = cfg(); if (!c.updateRepo) return Promise.resolve(setUpd({ state: 'off' })); if (!c.autoUpdate && !manual) return Promise.resolve(upd); if (checking) return checking; if (upd.state !== 'ready') setUpd({ state: 'checking' });
  return checking = Up.fetchUpdate({ repo: c.updateRepo, dir: Boot.dir, running: VERSION, runningDir: __dirname, engine: parseInt(process.versions.electron), get: getFile }).then(setUpd, e => setUpd({ state: 'error', message: e.message })).then(u => { if (u.state === 'engine') notify('Tradefloor needs a fresh install', 'Version ' + u.version + ' uses a newer engine. Run the installer once to get it.'); return u; }).finally(() => { checking = null; });
}
function applyUpdate(quiet, small) { if (upd.state !== 'ready') return; store.flushAll(); quitting = true; app.relaunch({ args: process.argv.slice(1).filter(a => !['--quiet', '--small'].includes(a)).concat(quiet ? [small ? '--small' : '--quiet'] : []) }); app.exit(0); }
/* Swap in as soon as you are not looking: minimized or behind other windows for a minute, or away from the computer. */
let awayAt = 0;
const idleSwap = () => { const away = !win.isFocused(); awayAt = away ? awayAt || Date.now() : 0; if (upd.state === 'ready' && cfg().autoUpdate && !paneOn && away && Date.now() - awayAt > 60000) applyUpdate(true, win.isMinimized()); };

/* ---------- schedule ---------- */
const jobs = { items: [loadItems, 180000], ads: [pollAds, 45000], trades: [pollTrades, 30000], out: [async () => { if (me) { await loadTrades('Outbound'); checkOutbound(); } }, 600000], done: [async () => { if (me) await loadTrades('Completed'); }, 240000], inv: [async () => { if (myId() && S.itemsAt) await loadInventory(myId(), true); }, 900000], watch: [pollWatch, 120000] }, busy = {};
async function run(n) { if (busy[n]) return busy[n]; return busy[n] = jobs[n][0]().then(() => emit('health', api.health), e => { emit('health', api.health); if (e.status === 401 && me) { me = null; emit('me', null); askLogin(); } }).finally(() => { delete busy[n]; }); }
let asked = false;
function askLogin() { if (asked || me) return; asked = true; openPane('https://www.roblox.com/login'); emit('toast', 'Roblox signed you out. Log in once and you are set again.'); }
async function start() {
  const c = store.get('items', null); if (c?.raw) try { db = Core.parseItems(...c.raw); S.itemsAt = c.at; } catch {} const i = store.get('inv', null); if (i && i.uid === cfg().userId) S.inv = i;
  for (const n in jobs) every(jobs[n][1], () => run(n));
  let out = false; await Promise.all([run('items'), checkMe().then(m => { out = !m; }, () => {})]); if (out && login.had) setTimeout(askLogin, 1500); if (me && me.id !== cfg().userId) { store.set('settings', { ...store.get('settings', {}), userId: me.id, username: me.name }); emit('settings', cfg()); }
  setTimeout(checkUpdate, 8000); every(20 * 60000, () => checkUpdate()); every(15000, idleSwap);
  await run('inv'); run('ads'); await run('trades'); run('done').then(() => run('out')); run('watch');
}

/* ---------- what the screen may ask for ---------- */
const csv = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v) && isNaN(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
let booted = false;
const handlers = {
  boot: () => (booted || (booted = true, Boot?.loaded()), { ...pub(), me, settings: cfg(), inv: S.inv, trades: S.trades, ads: { hits: S.hits, ...S.adStats }, watch: watch(), locked: locked(), worth: store.get('worth', []), ledger: store.get('ledger', []), changes: store.get('changes', []), prices: store.get('prices', {}), thumbs: Object.fromEntries(Object.entries(store.get('thumbs', {})).map(([k, v]) => [k, v[0]])), saved: store.get('saved', []), health: api.health, platform: process.platform, version: VERSION, update: upd, news: store.get('news', null), problems }),
  settings: p => { if (p.updateRepo && !Up.REPO.test(p.updateRepo)) delete p.updateRepo; const s = { ...store.get('settings', {}), ...p }; store.set('settings', s); if ('hotkey' in p) hotkey(); if ('radar' in p && p.radar) run('ads'); rematch(); emit('settings', cfg()); return cfg(); },
  watch: w => { store.set('watch', w); rematch(); return w; }, locked: l => { store.set('locked', l); rematch(); return l; }, saved: l => store.set('saved', l.slice(0, 100)),
  useName: async n => { const u = await api.findUser(String(n).trim()); if (!u) throw new Error('No Roblox account is called "' + n + '".'); const inv = await loadInventory(u.id, true); handlers.settings({ userId: u.id, username: u.name }); return { inv, name: u.name }; },
  person: async q => { q = String(q).trim(); const m = /users\/(\d+)/.exec(q); let u = m ? await api.user(m[1]) : await api.findUser(q); if (!u) throw new Error('No Roblox account is called "' + q + '".'); const [inv, can] = await Promise.all([loadInventory(u.id, false), me && me.id !== u.id ? api.canTrade(u.id).then(r => r?.canTrade ?? null, () => null) : null]); return { id: u.id, name: u.name, display: u.displayName, inv, can }; },
  trades: ({ type, more }) => loadTrades(type, more ? S.trades[type]?.next : null), refresh: async () => { await run('items'); await Promise.all(['inv', 'ads', 'trades'].map(run)); return true; },
  prices, thumbs, itemPage, pane: ({ url, pick }) => openPane(url, pick), paneClose: closePane, paneBack: () => { if (paneAlive()) pane.webContents.navigationHistory.goBack(); }, paneReload: () => { if (paneAlive()) pane.webContents.reload(); },
  paneBounds: b => { if (paneAlive() && paneOn) pane.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(0, Math.round(b.width)), height: Math.max(0, Math.round(b.height)) }); },
  signin: () => openPane('https://www.roblox.com/login'), signout: async () => { closePane(); await rbx.clearStorageData(); login.drop(); me = null; S.trades = {}; seenIn = null; emit('me', null); emit('trades', { type: 'Inbound', list: [] }); return true; },
  problem: p => { report('Screen: ' + String(p?.where || '').slice(0, 80), String(p?.text || '').slice(0, 1200)); }, clearProblems: () => { problems.length = 0; store.set('problems', []); return []; }, count: ({ id, on }) => { const L = store.get('ledger', []); const x = L.find(x => x.id === id); if (x) x.count = !!on; store.set('ledger', L); return L; },
  updCheck: () => checkUpdate(true), updApply: () => applyUpdate(false), updRepo: r => { r = String(r).trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''); if (r && !Up.REPO.test(r)) throw new Error('Type it like yourname/tradefloor.'); handlers.settings({ updateRepo: r }); return checkUpdate(true); }, newsSeen: () => { store.set('news', null); },
  copy: t => clipboard.writeText(String(t)), forget: id => { store.set('ledger', store.get('ledger', []).filter(x => x.id !== id)); return store.get('ledger', []); },
  backup: async () => { const r = await dialog.showSaveDialog(win, { defaultPath: 'Tradefloor-backup.json' }); if (r.canceled) return null; const o = { app: 'tradefloor', v: 1 }; for (const k of ['settings', 'watch', 'locked', 'saved', 'ledger', 'worth', 'changes']) o[k] = store.get(k, null); fs.writeFileSync(r.filePath, JSON.stringify(o)); return r.filePath; },
  restore: async () => { const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Tradefloor backup', extensions: ['json'] }], properties: ['openFile'] }); if (r.canceled) return null; return merge(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))); },
  csv: async () => { const r = await dialog.showSaveDialog(win, { defaultPath: 'Tradefloor-ledger.csv' }); if (r.canceled) return null; const n = l => l.items.map(i => db.items[i.id]?.name || i.name).join(' + ') + (l.robux ? ' + ' + l.robux + ' Robux' : ''); fs.writeFileSync(r.filePath, '\ufeff' + [['Date', 'Partner', 'Gave', 'Got', 'Value gave', 'Value got', 'Profit', 'Estimated'], ...store.get('ledger', []).map(x => [new Date(x.ts).toISOString().slice(0, 10), x.partner.name, n(x.give), n(x.get), x.gave, x.got, x.got - x.gave, x.approx ? 'yes' : ''])].map(l => l.map(csv).join(',')).join('\r\n')); return r.filePath; },
};
/* Restoring adds the other computer's history to this one instead of replacing it. */
function merge(b) {
  if (b?.app !== 'tradefloor') throw new Error('That file is not a Tradefloor backup.'); const by = (a, c, k) => [...new Map([...(Array.isArray(c) ? c : []), ...a].map(x => [k(x), x])).values()];
  store.set('ledger', by(store.get('ledger', []), b.ledger, x => x.id).sort((x, y) => y.ts - x.ts)); store.set('worth', by(store.get('worth', []), b.worth, x => x.uid + x.day).sort((x, y) => x.t - y.t)); store.set('saved', by(store.get('saved', []), b.saved, x => x.id)); store.set('watch', { ...b.watch, ...watch() }); store.set('locked', { ...b.locked, ...locked() }); store.set('settings', { ...b.settings, ...store.get('settings', {}) }); rematch(); return handlers.boot();
}
ipcMain.handle('call', async (e, m, a) => {
  if (e.sender !== win?.webContents || !Object.hasOwn(handlers, m)) return { error: 'Not allowed.' };
  try { return { ok: await handlers[m](a) }; } catch (x) { if (x instanceof TypeError || x instanceof ReferenceError || x instanceof RangeError) report('Request ' + m, x); return { error: x.message || String(x), status: x.status }; }
});
function hotkey() { globalShortcut.unregisterAll(); const k = cfg().hotkey; if (k) try { globalShortcut.register(k, () => win.isFocused() ? win.minimize() : (show(), emit('go', { view: 'palette' }))); } catch {} }

app.on('second-instance', show); app.on('activate', () => show());
app.on('before-quit', () => { quitting = true; store?.flushAll(); }); app.on('will-quit', () => { globalShortcut.unregisterAll(); store?.flushAll(); }); app.on('window-all-closed', () => app.quit());
app.on('web-contents-created', (_, w) => w.on('will-attach-webview', e => e.preventDefault()));
app.whenReady().then(async () => {
  store = makeStore(path.join(app.getPath('userData'), 'desk'), report); problems.push(...store.get('problems', []).filter(p => p.v === VERSION)); rbx = session.fromPartition('persist:roblox');
  rbx.setPermissionRequestHandler((_, p, cb) => cb(false)); session.defaultSession.setPermissionRequestHandler((_, p, cb) => cb(false));
  login = await keepLogin(rbx, safeStorage, path.join(app.getPath('userData'), 'login.bin'));
  api = makeApi(globalThis.__tfFetch || ((u, o) => (o.auth || u.includes('rolimons') ? rbx : session.defaultSession).fetch(u, { method: o.method, headers: o.headers, body: o.body, signal: o.signal, credentials: o.auth ? 'include' : 'omit' })));
  const b = store.get('window', { width: 1560, height: 940 }), on = b.x == null || screen.getAllDisplays().some(d => b.x < d.bounds.x + d.bounds.width - 80 && b.x + b.width > d.bounds.x + 80 && b.y >= d.bounds.y - 10 && b.y < d.bounds.y + d.bounds.height - 80); if (!on) { delete b.x; delete b.y; }
  win = new BrowserWindow({ ...b, minWidth: 1000, minHeight: 640, title: 'Tradefloor', backgroundColor: '#232625', show: false, titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 16, y: 17 }, ...(process.platform !== 'darwin' ? { titleBarOverlay: { color: '#00000000', symbolColor: '#ECEAE2', height: 46 } } : {}), icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  win.once('ready-to-show', () => process.argv.includes('--small') ? win.minimize() : process.argv.includes('--quiet') ? win.showInactive() : win.show()); win.webContents.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit' && d.reason !== 'killed') Boot?.fail('Window crashed: ' + d.reason); });
  { const was = store.get('ran', null); if (was && Up.newer(VERSION, was)) { let notes = []; try { notes = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8')).notes || []; } catch {} store.set('news', { version: VERSION, notes: notes.slice(0, 6).map(String) }); } store.set('ran', VERSION); } win.on('close', e => { if (!win.isMinimized() || win.getNormalBounds().width > 400) store.set('window', win.getNormalBounds()); if (process.platform === 'darwin' && !quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'ui', 'index.html')); hotkey(); start();
  if (globalThis.__tfTest) globalThis.__tfTest({ win, run, S, handlers, store, getPane: () => pane, rbx, checkUpdate, applyUpdate, VERSION, getDb: () => db, merge });
});
