'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Notification, globalShortcut, clipboard, Menu, safeStorage, screen } = require('electron');
const path = require('path'), fs = require('fs');
const Core = require('./lib/core.js'), makeApi = require('./lib/api.js'), makeStore = require('./lib/store.js'), keepLogin = require('./lib/login.js'), fillCode = require('./lib/fill.js'), Ext = require('./lib/ext.js');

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
const S = { itemsAt: 0, adsAt: 0, inv: null, trades: {}, ads: new Map(), hits: [], adStats: { seen: 0, last: 0 }, moves: new Map(), leads: [], looked: new Map(), checked: 0, on: {} };
const DEF = { ...Core.DEFAULTS, radar: true, notify: true, notifyTrades: true, notifyAds: true, useExts: true, zoom: 1, chromeProfile: '', adMinPct: 3, adMinValue: 0, username: '', userId: null, effects: 'full', updateRepo: 'flapjack2786-design/tradefloor', autoUpdate: true, hotkey: 'CommandOrControl+Shift+Y' };
const cfg = () => { const s = store.get('settings', {}); return { ...DEF, ...s, demandAdj: { ...DEF.demandAdj, ...s.demandAdj }, trendAdj: { ...DEF.trendAdj, ...s.trendAdj }, ranges: { ...DEF.ranges, ...s.ranges } }; };
const emit = (ch, d) => { try { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('ev', ch, d); } catch {} };
const myId = () => me?.id || cfg().userId || null;
const locked = () => store.get('locked', {});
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
  if (ch.length) checkOutbound(); recheck();
  emit('items', pub()); return pub();
}
const pub = () => ({ items: db.items, at: S.itemsAt });

async function loadInventory(uid, own) {
  const r = await api.inventory(uid);
  if (r.playerPrivacyEnabled) throw new Error('This inventory is private, so nobody can see the items.');
  const holds = new Set((Array.isArray(r.holds) ? r.holds : Object.values(r.holds || {})).flat().map(String)), copies = [];
  for (const id in r.playerAssets || {}) for (const u of r.playerAssets[id]) copies.push({ id: db.alias[id] || id, uaid: String(u), hold: holds.has(String(u)) });
  const inv = { uid: +uid, copies, premium: r.premium, lastOnline: r.lastOnline, scanned: r.chartNominalScanTime ? r.chartNominalScanTime * 1000 : null, at: Date.now() };
  if (own) { S.inv = inv; S.index = null; store.set('inv', inv); emit('inv', inv); recheck(); }
  return inv;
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
  S.trades[type] = { list, next: r.nextPageCursor || null, at: Date.now() }; if (type === 'Completed') record(list); if (type === 'Outbound') logSent(list);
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
  const { list } = await loadTrades('Inbound'); inboundLeads(list); const ids = new Set(list.map(t => t.id));
  if (seenIn) { const add = list.filter(t => !seenIn.has(t.id) && !t.error && Core.evaluate(db, t.give, t.get, cfg()).verdict === 'win'); // only trades that pay you are worth an interruption
    if (add.length && cfg().notifyTrades) { const t = add[0], e = Core.evaluate(db, t.give, t.get, cfg()), w = { win: 'Win', fair: 'Fair', loss: 'Loss', check: 'Check by hand', empty: 'New trade' }[e.verdict]; notify(w + ': ' + t.partner.display + ' sent a trade', fmt(e.give.value) + ' for ' + fmt(e.get.value) + ' (' + (e.pct >= 0 ? '+' : '') + e.pct.toFixed(1) + '%)' + (add.length > 1 ? ', and ' + (add.length - 1) + ' more' : ''), { view: 'trades', id: t.id }); } }
  seenIn = ids;
}
const warned = new Set();
function checkOutbound() {
  for (const t of S.trades.Outbound?.list || []) { if (t.error || warned.has(t.id)) continue; const e = Core.evaluate(db, t.give, t.get, cfg()); if (e.verdict === 'loss') { warned.add(t.id); if (cfg().notifyTrades) notify('A trade you sent is now a loss', 'To ' + t.partner.display + ': ' + e.pct.toFixed(1) + '%. Cancel it if you no longer want it.', { view: 'trades', type: 'Outbound', id: t.id }); } }
}

/* ---------- ad radar ---------- */
function matchAll(ads) {
  const mine = S.inv?.copies || [], c = cfg(), o = { locked: locked(), cfg: c }; if (!S.index) S.index = Core.buildIndex(Core.pool(db, mine, o.locked)); o.index = S.index;
  return ads.filter(a => a.uid !== myId()).map(a => Core.matchAd(db, a, mine, o)).filter(Boolean);
}
/* When each trader last posted an ad, and how many they posted in the last 45 minutes. */
const active = () => { const o = {}; for (const a of S.ads.values()) { const x = o[a.uid] ||= [0, 0]; x[0] = Math.max(x[0], a.ts); x[1]++; } return o; };
const alerted = new Set();
async function pollAds() {
  if (!cfg().radar || !S.itemsAt) return; const raw = (await api.ads()).map(Core.parseAd), first = !S.ads.size, fresh = raw.filter(a => !S.ads.has(a.id));
  for (const a of raw) S.ads.set(a.id, a); const old = Date.now() - 45 * 60000; for (const [k, a] of S.ads) if (a.ts < old) S.ads.delete(k);
  S.adStats = { seen: S.ads.size, last: Date.now() }; const hits = matchAll(fresh); S.hits = hits.concat(S.hits).filter(h => h.ad.ts >= old).sort((a, b) => b.ad.ts - a.ad.ts).slice(0, 600);
  remember(fresh); addLeads(fresh.map(a => ({ uid: a.uid, name: a.name, want: a.want.items, tags: a.want.tags, src: 'ad', at: a.ts }))); emit('ads', { hits: S.hits, act: active(), ...S.adStats });
  if (!first && cfg().notifyAds) { const c = cfg(), g = hits.filter(h => (h.kind === 'exact' && h.ev.adjPct >= c.adMinPct && h.ev.verdict === 'win' && h.ev.get.value >= c.adMinValue) && !alerted.has(h.ad.uid + ':' + h.ad.offer.items)).sort((a, b) => b.ev.adjPct - a.ev.adjPct);
    for (const h of g) alerted.add(h.ad.uid + ':' + h.ad.offer.items);
    if (g.length) { const h = g[0]; notify(h.ad.name + ' wants your item', '+' + fmt(h.ev.diff) + ' for you' + (g.length > 1 ? ', and ' + (g.length - 1) + ' more matches' : ''), { view: 'radar', id: h.ad.id }); } }
}
function rematch() { if (!S.itemsAt) return; S.index = null; S.hits = matchAll([...S.ads.values()]).sort((a, b) => b.ad.ts - a.ad.ts).slice(0, 600); emit('ads', { hits: S.hits, act: active(), ...S.adStats }); }

/* ---------- the hunt: finds people and works out the best offer for each. It only looks and suggests; you send. ---------- */
const HOUR = 36e5, done = () => { const d = store.get('done', {}), now = Date.now(); for (const k in d) if (now - d[k] > 24 * HOUR) delete d[k]; return d; };
const setDone = uid => { const d = done(); d[uid] = Date.now(); store.set('done', d); S.moves.delete(+uid); emit('done', d); sendMoves(); };
const sendMoves = () => emit('moves', { list: [...S.moves.values()], checked: S.checked });
/* People who already sent you something first, then people posting ads now, then recent owners. */
/* What each trader has asked for while the app was open. Remembered between runs, so an owner who wanted your item last week is still a good lead. */
const wishes = () => store.get('wishes', {});
function remember(ads) { const w = wishes(); for (const a of ads) if (a.uid && a.want.items.length) { const x = w[a.uid] ||= { i: {}, at: 0 }; for (const i of a.want.items) x.i[i] = (x.i[i] || 0) + 1; x.at = a.ts; const k = Object.keys(x.i); if (k.length > 12) for (const i of k.sort((p, q) => x.i[p] - x.i[q]).slice(0, k.length - 12)) delete x.i[i]; } const K = Object.keys(w); if (K.length > 3000) for (const k of K.sort((p, q) => w[p].at - w[q].at).slice(0, K.length - 2500)) delete w[k]; store.set('wishes', w); }
const wantsOf = x => [...new Set([...(x.want || []), ...Object.keys(wishes()[x.uid]?.i || {})])];
/* Every offer you send, and how it ended. This is what the odds learn from. */
const sentLog = () => store.get('sentLog', []), brain = () => { const l = sentLog(); return { learn: Core.learn(l), log: l.slice(-300) }; };
function logSent(list) {
  const l = sentLog(), have = new Set(l.map(x => x.id)); let n = 0; for (const t of list) { if (t.error || have.has(t.id) || !t.give.items.length || !t.get.items.length) continue; const g = t.give.items.map(i => i.id), r = t.get.items.map(i => i.id); if (![...g, ...r].every(i => db.items[i])) continue; const e = Core.evaluate(db, t.give, t.get, cfg()); l.push({ id: t.id, uid: t.partner.id, name: t.partner.name, give: g, get: r, gain: e.diff, pct: e.pct, key: Core.learnKey(g, r, e.pct), at: Date.parse(t.created) || Date.now(), state: 'waiting' }); n++; }
  if (n) { store.set('sentLog', l.slice(-600)); emit('brain', brain()); }
}
async function outcomes() {
  if (!me) return; const l = sentLog(), wait = new Map(l.filter(x => x.state === 'waiting').map(x => [x.id, x])); if (!wait.size) return; let n = 0;
  for (const type of ['Completed', 'Inactive']) for (const r of (await api.trades(type)).data || []) { const x = wait.get(r.id); if (!x) continue; x.state = type === 'Completed' ? 'yes' : /counter/i.test(r.status || '') ? 'counter' : 'no'; x.ended = Date.now(); n++; }
  if (n) { store.set('sentLog', l); emit('brain', brain()); recheck(); }
}
const FIRST = { sent: 0, ad: 1, owner: 2 };
function addLeads(l) { const have = new Set(S.leads.map(x => x.uid)); const own = new Set((S.inv?.copies || []).map(c => c.id)); for (const x of l) x.hot = x.src !== 'sent' && wantsOf(x).some(i => own.has(i)) ? 1 : 0; S.leads = l.filter(x => x.uid && x.uid !== myId() && (x.src === 'sent' || !have.has(x.uid))).concat(S.leads).sort((a, b) => FIRST[a.src] - FIRST[b.src] || (b.hot || 0) - (a.hot || 0) || (b.at || 0) - (a.at || 0)).slice(0, 400); }
const mineIndex = () => { if (!S.index) S.index = Core.buildIndex(Core.pool(db, S.inv.copies, locked())); return S.index; };
/* Values or your items changed, so throw out every suggestion that no longer holds up. */
function recheck() {
  if (!S.inv) return; const n = {}; for (const i of Core.pool(db, S.inv.copies, locked())) n[i.id] = (n[i.id] || 0) + 1; const c = cfg();
  for (const [k, v] of S.moves) { const u = {}, e = Core.evaluate(db, { items: v.give }, { items: v.get }, c); if (e.verdict !== 'win' || e.pct < c.winPct || !v.give.every(i => (u[i] = (u[i] || 0) + 1) <= (n[i] || 0)) || Date.now() - v.found > 2 * HOUR) { S.moves.delete(k); S.looked.delete(k); } else Object.assign(v, { gain: e.diff, pct: e.pct, rate: e.diff * v.odds }); }
  sendMoves();
}
/* Who is on Roblox right now. Asked for the people in your list only. */
async function pollOnline() {
  if (!me) return; const act = active(), ids = [...new Set([...(S.trades.Inbound?.list || []).map(t => t.partner.id), ...S.moves.keys(), ...S.hits.filter(h => h.ev.verdict === 'win').map(h => h.ad.uid)])].filter(Boolean).sort((a, b) => (act[b]?.[0] || 0) - (act[a]?.[0] || 0)).slice(0, 100), on = {};
  for (let k = 0; k < ids.length; k += 50) for (const p of await api.online(ids.slice(k, k + 50))) on[p.userId] = p.userPresenceType; S.on = on; emit('on', on);
}
let pageAt = 0; const paged = new Map();
/* No fresh ads left to check: look up recent owners of wanted items you could split one of yours into. */
async function ownerLeads() {
  const M = mineIndex().singles; if (!M.length || Date.now() - pageAt < 45000) return; pageAt = Date.now(); const top = M[Math.floor(Math.random() * Math.min(M.length, 8))].base;
  const L = Object.values(db.items).filter(i => !i.proj && i.trend !== 0 && i.demand >= 2 && i.base >= top * .3 && i.base <= top * 1.1 && Date.now() - (paged.get(i.id) || 0) > 3 * HOUR); if (!L.length) return;
  const i = L[Math.floor(Math.random() * L.length)]; paged.set(i.id, Date.now()); const o = await api.owners(i.type === 'Bundle' ? i.bundleId : i.id, i.type === 'Bundle') || {}, ms = v => v ? v * (v < 1e11 ? 1000 : 1) : 0;
  addLeads((o.owner_ids || []).map((u, k) => ({ uid: u, name: o.owner_names?.[k] || '', src: 'owner', at: ms(o.bc_last_online?.[k]) })).filter(x => x.name && x.at > Date.now() - HOUR && !S.looked.has(x.uid)).sort((a, b) => b.at - a.at).slice(0, 15));
}
async function hunt() {
  if (!S.inv || !S.itemsAt || !mineIndex().singles.length) return; const bad = api.health['api.rolimons.com']; if (bad && !bad.ok && Date.now() - bad.at < 60000) return;
  const d = done(); let x; const key = x => x.src === 'sent' ? 's' + x.uid : x.uid; while ((x = S.leads.shift())) if ((!d[x.uid] || x.src === 'sent') && !(Date.now() - (S.looked.get(key(x)) || 0) < 2 * HOUR)) break; if (!x) return ownerLeads();
  S.looked.set(key(x), Date.now()); if (S.looked.size > 6000) S.looked.delete(S.looked.keys().next().value);
  let inv; try { inv = await loadInventory(x.uid, false); } catch { return; } S.checked++; x.want = wantsOf(x);
  const p = Core.plan(db, S.inv.copies, inv.copies, { ...x, learn: Core.learn(sentLog()), cfg: cfg(), locked: locked(), index: mineIndex() }); emit('scan', { name: x.name, hit: !!p, at: Date.now() }); if (!p) return sendMoves();
  if (me && (await api.canTrade(x.uid).catch(() => null))?.canTrade === false) return sendMoves();
  S.moves.set(x.uid, { uid: x.uid, name: x.name, src: x.src, at: x.at, want: x.want.slice(0, 12), tags: x.tags || [], found: Date.now(), ...p });
  if (S.moves.size > 80) S.moves.delete([...S.moves.values()].sort((a, b) => a.rate - b.rate)[0].uid); sendMoves();
}
/* Someone who sent you a bad offer still wants your item. Work out a version that pays you. */
function inboundLeads(list) { addLeads(list.filter(t => !t.error && t.give.items.length && Core.evaluate(db, t.give, t.get, cfg()).verdict !== 'win').map(t => { const w = t.give.items.map(i => i.id); return { uid: t.partner.id, name: t.partner.name, want: w, asked: [w], src: 'sent', at: Date.parse(t.created) }; })); }

async function thumbs(ids) {
  const T = store.get('pics', {}), now = Date.now(), need = [...new Set(ids)].filter(i => db.items[i] && !(T[i] && now - T[i][1] < 14 * 864e5));
  for (const bundle of [false, true]) { const g = need.filter(i => !!(db.items[i].bundleId) === bundle), key = i => bundle ? db.items[i].bundleId : i;
    for (let k = 0; k < g.length; k += 100) { const part = g.slice(k, k + 100), r = await api.thumbs(part.map(key), bundle).catch(() => []), by = Object.fromEntries(r.map(x => [x.targetId, x])); for (const i of part) { const x = by[key(i)]; if (x?.state === 'Completed') T[i] = [x.imageUrl, now]; } } }
  store.set('pics', T); return Object.fromEntries(ids.filter(i => T[i]).map(i => [i, T[i][0]]));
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
  w.on('did-stop-loading', () => { mark(); fillTrade(); }); w.on('did-fail-load', (_, code, d, u, main) => { if (main && code !== -3) emit('pane', { open: paneOn, url: u, error: "This page didn't load. Check your internet, then reload." }); });
}
/* Outlines the items you planned on Roblox's own trade page. It only draws; it never clicks. */
function mark() {
  if (!paneAlive() || !pick || !/^https:\/\/www\.roblox\.com\//.test(pane.webContents.getURL())) return;
  const sel = pick.ids.map(i => db.items[i]).filter(Boolean).flatMap(i => [`a[href*="/catalog/${i.id}/"]`, `a[href$="/catalog/${i.id}"]`, ...(i.bundleId ? [`a[href*="/bundles/${i.bundleId}"]`] : [])]), who = pick.user ? `.trade-row a[href*="/users/${+pick.user}/"]` : '';
  pane.webContents.executeJavaScriptInIsolatedWorld(991, [{ code: `(()=>{const S=${JSON.stringify(sel.join(','))},U=${JSON.stringify(who)};let st=document.getElementById('tf-mark');if(!st){st=document.createElement('style');st.id='tf-mark';st.textContent='.tf-mark{outline:3px solid #4DF29A!important;outline-offset:2px;border-radius:6px}';document.head.append(st)}const go=()=>{document.querySelectorAll('.tf-mark').forEach(e=>e.classList.remove('tf-mark'));if(S)document.querySelectorAll(S).forEach(a=>(a.closest('li,.trade-item-card,.item-card,.item-card-container')||a).classList.add('tf-mark'));if(U)document.querySelectorAll(U).forEach(a=>a.closest('.trade-row').classList.add('tf-mark'))};clearInterval(window.__tf);window.__tf=setInterval(go,700);go()})()` }]).catch(() => {});
}
/* Puts the planned items in for you. The Make Offer button stays yours. */
const keys = id => { const i = db.items[id]; return { id, name: i.name, keys: [...(i.type === 'Bundle' ? [] : ['catalog/' + i.id]), ...(i.bundleId ? ['bundles/' + i.bundleId] : [])] }; };
const jobOf = f => ({ uid: f.uid, give: f.give.map(keys), get: f.get.map(keys), giveR: f.giveR || 0, getR: f.getR || 0 });
async function fillTrade() {
  const p = pick; if (!p?.fill || p.busy || p.done || !paneAlive() || !/\/users\/\d+\/trade/.test(pane.webContents.getURL())) return; p.busy = true; emit('fill', { state: 'busy' });
  let r;
  try { r = await pane.webContents.executeJavaScriptInIsolatedWorld(991, [{ code: fillCode(jobOf(p.fill)) }]); } catch { r = { state: 'elsewhere' }; }
  p.busy = false; if (pick !== p) return; if (r.state !== 'elsewhere') p.done = true; if (r.state === 'failed' && r.why !== 'gone') report('Fill trade', new Error(r.why + ' ' + JSON.stringify(r.missing || []))); emit('fill', r);
}
/* ---------- your Chrome extensions, inside the app's Roblox page ---------- */
let extAt = { profiles: [], profile: '', list: [] }, extRun = null;
const extHost = () => rbx.extensions || rbx;
function loadExts() { return extRun = (extRun || Promise.resolve()).then(async () => {
  const c = cfg(), ps = Ext.profiles(globalThis.__tfChrome || Ext.DATA), p = Ext.choose(ps, c.chromeProfile), H = extHost(), list = [];
  for (const e of H.getAllExtensions()) H.removeExtension(e.id);
  for (const x of c.useExts === false || !p ? [] : p.list) try { await H.loadExtension(x.path); list.push({ name: x.name, ok: true }); } catch (e) { list.push({ name: x.name, ok: false }); }
  extAt = { profiles: ps.map(x => ({ dir: x.dir, name: x.name, n: x.list.length })), profile: p?.dir || '', list }; emit('exts', extAt); return extAt;
}).catch(e => { report('Extensions', e); return extAt; }); }
/* Roblox answered yes to your offer: mark it done and line up the next one. */
function watchSends() { rbx.webRequest.onCompleted({ urls: ['https://trades.roblox.com/*'] }, d => { if (d.method === 'POST' && d.statusCode === 200 && /\/trades\/send\/?$/.test(new URL(d.url).pathname) && pane && d.webContentsId === pane.webContents.id && pick?.fill) sentNow(pick.fill.uid); }); }
function sentNow(uid) { setDone(uid); emit('sent', uid); setTimeout(() => run('out'), 4000); }
async function afterLogin() { const was = me?.id; await checkMe().catch(() => {}); if (me && me.id !== was) { const s = store.get('settings', {}); store.set('settings', { ...s, userId: me.id, username: me.name }); S.trades = {}; seenIn = null; emit('settings', cfg()); await loadInventory(me.id, true).then(rematch).catch(e => emit('toast', e.message)); run('trades'); run('done'); } }
async function openPane(url, p) {
  if (!okHost(url)) throw new Error('That page is not on Roblox or Rolimon\'s.'); makePane(); pick = p || null; await Promise.race([extRun, new Promise(r => setTimeout(r, 4000))]);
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
const jobs = { items: [loadItems, 180000], ads: [pollAds, 30000], trades: [pollTrades, 30000], out: [async () => { if (me) { await loadTrades('Outbound'); checkOutbound(); } }, 600000], done: [async () => { if (me) await loadTrades('Completed'); }, 240000], inv: [async () => { if (myId() && S.itemsAt) await loadInventory(myId(), true); }, 900000], hunt: [hunt, 1600], ends: [outcomes, 180000], online: [pollOnline, 25000] }, busy = {};
async function run(n) { if (busy[n]) return busy[n]; return busy[n] = jobs[n][0]().then(() => emit('health', api.health), e => { emit('health', api.health); if (e.status === 401 && me) { me = null; emit('me', null); askLogin(); } }).finally(() => { delete busy[n]; }); }
let asked = false;
function askLogin() { if (asked || me) return; asked = true; openPane('https://www.roblox.com/login'); emit('toast', 'Roblox signed you out. Log in once and you are set again.'); }
async function start() {
  const c = store.get('items', null); if (c?.raw) try { db = Core.parseItems(...c.raw); S.itemsAt = c.at; } catch {} const i = store.get('inv', null); if (i && i.uid === cfg().userId) S.inv = i;
  for (const n in jobs) every(jobs[n][1], () => run(n));
  let out = false; await Promise.all([run('items'), checkMe().then(m => { out = !m; }, () => {})]); if (out && login.had) setTimeout(askLogin, 1500); if (me && me.id !== cfg().userId) { store.set('settings', { ...store.get('settings', {}), userId: me.id, username: me.name }); emit('settings', cfg()); }
  setTimeout(checkUpdate, 8000); every(2 * 60000, () => checkUpdate()); every(15000, idleSwap);
  await run('inv'); run('ads'); await run('trades'); run('done').then(() => run('out'));
}

/* ---------- what the screen may ask for ---------- */
let booted = false;
const handlers = {
  boot: () => (booted || (booted = true, Boot?.loaded()), { ...pub(), me, settings: cfg(), inv: S.inv, trades: S.trades, ads: { hits: S.hits, act: active(), ...S.adStats }, on: S.on, exts: extAt, brain: brain(), moves: { list: [...S.moves.values()], checked: S.checked }, done: done(), locked: locked(), ledger: store.get('ledger', []), thumbs: Object.fromEntries(Object.entries(store.get('pics', {})).map(([k, v]) => [k, v[0]])), health: api.health, platform: process.platform, version: VERSION, update: upd, news: store.get('news', null), problems }),
  settings: p => { if (p.updateRepo && !Up.REPO.test(p.updateRepo)) delete p.updateRepo; const s = { ...store.get('settings', {}), ...p }; store.set('settings', s); if ('hotkey' in p) hotkey(); if ('zoom' in p) win.webContents.setZoomFactor([1, 1.15, 1.3].includes(p.zoom) ? p.zoom : 1); if ('radar' in p && p.radar) run('ads'); rematch(); recheck(); if ('winPct' in p) { S.looked.clear(); addLeads([...S.ads.values()].map(a => ({ uid: a.uid, name: a.name, want: a.want.items, tags: a.want.tags, src: 'ad', at: a.ts }))); inboundLeads(S.trades.Inbound?.list || []); } emit('settings', cfg()); return cfg(); },
  locked: l => { store.set('locked', l); rematch(); recheck(); return l; }, skip: uid => setDone(uid),
  /* After you close Roblox: did an offer to this person really go out? */
  sent: async uid => { if (!me) return false; const r = await api.trades('Outbound'), ok = (r.data || []).some(t => +t.user?.id === +uid && Date.now() - Date.parse(t.created) < 20 * 60000); if (ok) setDone(uid); return ok; },
  useName: async n => { const u = await api.findUser(String(n).trim()); if (!u) throw new Error('No Roblox account is called "' + n + '".'); const inv = await loadInventory(u.id, true); handlers.settings({ userId: u.id, username: u.name }); return { inv, name: u.name }; },
  person: async q => { q = String(q).trim(); const m = /users\/(\d+)/.exec(q); let u = m ? await api.user(m[1]) : await api.findUser(q); if (!u) throw new Error('No Roblox account is called "' + q + '".'); const [inv, can] = await Promise.all([loadInventory(u.id, false), me && me.id !== u.id ? api.canTrade(u.id).then(r => r?.canTrade ?? null, () => null) : null]); return { id: u.id, name: u.name, display: u.displayName, inv, can }; },
  trades: ({ type, more }) => loadTrades(type, more ? S.trades[type]?.next : null), refresh: async () => { await run('items'); await Promise.all(['inv', 'ads', 'trades'].map(run)); return true; },
  exts: () => loadExts(),
  thumbs, pane: ({ url, pick }) => openPane(url, pick), paneClose: closePane, paneBack: () => { if (paneAlive()) pane.webContents.navigationHistory.goBack(); }, paneReload: () => { if (paneAlive()) pane.webContents.reload(); },
  paneBounds: b => { const z = win.webContents.getZoomFactor(); b = { x: b.x * z, y: b.y * z, width: b.width * z, height: b.height * z }; if (paneAlive() && paneOn) pane.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(0, Math.round(b.width)), height: Math.max(0, Math.round(b.height)) }); },
  signin: () => openPane('https://www.roblox.com/login'), signout: async () => { closePane(); await rbx.clearStorageData(); login.drop(); me = null; S.trades = {}; seenIn = null; emit('me', null); emit('trades', { type: 'Inbound', list: [] }); return true; },
  problem: p => { report('Screen: ' + String(p?.where || '').slice(0, 80), String(p?.text || '').slice(0, 1200)); }, clearProblems: () => { problems.length = 0; store.set('problems', []); return []; },
  updCheck: () => checkUpdate(true), updApply: () => applyUpdate(false), updRepo: r => { r = String(r).trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''); if (r && !Up.REPO.test(r)) throw new Error('Type it like yourname/tradefloor.'); handlers.settings({ updateRepo: r }); return checkUpdate(true); }, newsSeen: () => { store.set('news', null); },
  copy: t => clipboard.writeText(String(t)),
};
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
  win = new BrowserWindow({ ...b, minWidth: 1000, minHeight: 640, title: 'Tradefloor', backgroundColor: '#0C0D11', show: false, titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden', trafficLightPosition: { x: 16, y: 17 }, ...(process.platform !== 'darwin' ? { titleBarOverlay: { color: '#00000000', symbolColor: '#F4F6FA', height: 46 } } : {}), icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  win.once('ready-to-show', () => process.argv.includes('--small') ? win.minimize() : process.argv.includes('--quiet') ? win.showInactive() : win.show()); win.webContents.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit' && d.reason !== 'killed') Boot?.fail('Window crashed: ' + d.reason); });
  { const was = store.get('ran', null); if (was && Up.newer(VERSION, was)) { let notes = []; try { notes = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8')).notes || []; } catch {} store.set('news', { version: VERSION, notes: notes.slice(0, 6).map(String) }); } store.set('ran', VERSION); } win.on('close', e => { if (!win.isMinimized() || win.getNormalBounds().width > 400) store.set('window', win.getNormalBounds()); if (process.platform === 'darwin' && !quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor([1, 1.15, 1.3].includes(cfg().zoom) ? cfg().zoom : 1)); win.loadFile(path.join(__dirname, 'ui', 'index.html')); hotkey(); watchSends(); loadExts(); start();
  if (globalThis.__tfTest) globalThis.__tfTest({ sentNow, win, run, S, handlers, store, getPane: () => pane, rbx, checkUpdate, applyUpdate, VERSION, getDb: () => db });
});
