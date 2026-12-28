/* Tradefloor core: pure trading maths. No network, no DOM. Runs in the app and in tests. */
(function (root, make) { if (typeof module === 'object') module.exports = make(); else root.Core = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_SIDE = 4, FEE = 0.30;
  const DEMAND = ['Terrible', 'Low', 'Normal', 'High', 'Amazing'];
  const TREND = ['Lowering', 'Unstable', 'Stable', 'Raising', 'Fluctuating'];
  const TAGS = [null, 'demand', 'rares', 'robux', 'any', 'upgrade', 'downgrade', 'rap', 'wishlist', 'projecteds', 'adds'];
  const DEFAULTS = {
    winPct: 3, lossPct: -3,
    // How much an item is really worth to you next to its listed value. Judgement calls, editable in Settings.
    demandAdj: { '-1': -6, 0: -14, 1: -7, 2: 0, 3: 3, 4: 6 },
    trendAdj: { '-1': 0, 0: -4, 1: -3, 2: 0, 3: 2, 4: -2 },
    projectedAdj: -30,
    ranges: { any: [-2, 5], upgrade: [2, 12], downgrade: [-10, 0] },
  };

  function parseItems(v2, v3) {
    const items = {}, alias = {};
    const row = (id, a, type) => {
      const long = a.length >= 10;
      return { id, type, name: String(a[0] || '').trim(), acr: a[1] || '', rap: +a[2] || 0, value: a[3] > 0 ? a[3] : null,
        base: a[4] > 0 ? a[4] : (a[3] > 0 ? a[3] : +a[2] || 0), demand: a[5] ?? -1, trend: a[6] ?? -1,
        proj: a[7] === 1, hyped: long && a[8] === 1, rare: (long ? a[9] : a[8]) === 1 };
    };
    const src = (v2 && v2.items) || {};
    for (const id in src) items[id] = row(id, src[id], 'Asset');
    const assets = v3 && v3.assets;
    if (assets) for (const id in assets) if (!items[id]) items[id] = row(id, assets[id], 'Asset');
    const bundles = (v3 && v3.bundles) || {};
    // Faces Roblox turned into bundles keep their old asset id on Rolimon's lists. Join the two by name.
    const moved = {};
    if (assets) for (const id in items) if (!assets[id]) (moved[items[id].name] ||= []).push(id);
    for (const b in bundles) {
      const r = row('b' + b, bundles[b], 'Bundle'), m = moved[r.name];
      if (m && m.length === 1) { alias['b' + b] = m[0]; items[m[0]].bundleId = b; } else { r.bundleId = b; items['b' + b] = r; }
    }
    return { items, alias };
  }
  const resolveId = (db, type, target) => { const k = (type === 'Bundle' ? 'b' : '') + target; return db.alias[k] || k; };

  function worth(it, cfg) {
    const c = { ...DEFAULTS, ...cfg };
    let pct = it.proj ? c.projectedAdj : (c.demandAdj[it.demand] ?? 0) + (c.trendAdj[it.trend] ?? 0);
    return Math.round(it.base * (1 + pct / 100));
  }
  function side(db, s, cfg, receiving) {
    const out = { value: 0, rap: 0, adj: 0, n: 0, unknown: 0, proj: [], items: [] };
    for (const raw of s.items || []) {
      const it = db.items[typeof raw === 'object' ? raw.id : raw]; out.n++;
      if (!it) { out.unknown++; continue; }
      out.items.push(it); out.value += it.base; out.rap += it.rap; out.adj += worth(it, cfg); if (it.proj) out.proj.push(it);
    }
    const r = Math.max(0, +s.robux || 0), net = receiving ? Math.floor(r * (1 - FEE)) : r;
    out.robux = r; out.robuxNet = net; out.value += net; out.rap += net; out.adj += net;
    return out;
  }
  const pct = (get, give) => give > 0 ? (get - give) / give * 100 : (get > 0 ? 100 : 0);

  function evaluate(db, give, get, cfg) {
    const c = { ...DEFAULTS, ...cfg }, a = side(db, give, c, false), b = side(db, get, c, true);
    const r = { give: a, get: b, diff: b.value - a.value, pct: pct(b.value, a.value), adjPct: pct(b.adj, a.adj), rapPct: pct(b.rap, a.rap), notes: [] };
    const note = (level, text) => r.notes.push({ level, text });
    if (!a.n && !a.robux || !b.n && !b.robux) { r.verdict = 'empty'; return r; }
    r.verdict = r.adjPct >= c.winPct ? 'win' : r.adjPct <= c.lossPct ? 'loss' : 'fair';
    if (r.verdict === 'win' && r.pct < 0) r.verdict = 'fair'; // good demand can rescue a small loss, but never turn it into a win
    if (b.proj.length) { note('bad', b.proj.map(i => i.name).join(', ') + (b.proj.length > 1 ? ' are' : ' is') + ' projected. The RAP is inflated and will likely fall.'); if (r.verdict === 'win') r.verdict = 'fair'; }
    if (a.proj.length) note('good', 'You would be getting rid of ' + a.proj.map(i => i.name).join(', ') + ', which is projected.');
    const top = l => l.reduce((m, i) => i.base > (m ? m.base : -1) ? i : m, null), ta = top(a.items), tb = top(b.items);
    if (ta && tb) {
      if (ta.demand >= 0 && tb.demand >= 0 && tb.demand <= ta.demand - 2) note('bad', 'Demand drops from ' + DEMAND[ta.demand] + ' to ' + DEMAND[tb.demand] + ', so it will be harder to trade on.');
      if (ta.demand >= 0 && tb.demand >= ta.demand + 2) note('good', 'Demand rises from ' + DEMAND[ta.demand] + ' to ' + DEMAND[tb.demand] + '.');
    }
    const fall = b.items.filter(i => i.trend === 0), rise = b.items.filter(i => i.trend === 3);
    if (fall.length) note('bad', fall.map(i => i.name).join(', ') + ' is trending down.');
    if (rise.length) note('good', rise.map(i => i.name).join(', ') + ' is trending up.');
    if (a.n && b.n && a.n < b.n && r.pct < 3) note('bad', 'You are splitting ' + a.n + ' into ' + b.n + '. People usually pay extra for that.');
    if (a.n > b.n && b.n && r.pct >= 0) note('good', 'You are upgrading ' + a.n + ' into ' + b.n + ' without overpaying.');
    const norap = b.items.filter(i => i.value == null).reduce((s, i) => s + i.base, 0);
    if (b.value && norap / b.value > .5) note('info', 'More than half of what you get has no set value, so it is priced on RAP only.');
    if (r.rapPct <= -12 && r.pct >= 0) note('info', 'You lose ' + Math.abs(r.rapPct).toFixed(0) + '% RAP even though value is even or better.');
    if (b.robux) note('info', 'Robux you receive is counted after the 30% fee: ' + b.robuxNet.toLocaleString('en-US') + '.');
    if (a.unknown || b.unknown) { r.verdict = 'check'; r.notes.unshift({ level: 'bad', text: (a.unknown + b.unknown) + ' item' + (a.unknown + b.unknown > 1 ? 's have' : ' has') + ' no price data, so the totals are too low. Check by hand.' }); }
    return r;
  }

  /* Best combinations of 1-4 copies whose total lands between lo and hi, closest to mid first.
     An index of every pair is built once per inventory and shared by every search on it. */
  function buildIndex(pool) {
    const count = {}, uniq = [];
    for (const p of pool) { if (!p.base) continue; if (!count[p.id]) uniq.push(p); count[p.id] = (count[p.id] || 0) + 1; }
    uniq.sort((x, y) => y.base - x.base);
    const P = uniq.length > 220 ? uniq.slice(0, 160).concat(uniq.slice(160).filter((_, i, l) => i % Math.ceil(l.length / 60) === 0)) : uniq;
    const pairs = [];
    for (let i = 0; i < P.length; i++) for (let j = i; j < P.length; j++) if (i !== j || count[P[i].id] > 1) pairs.push([P[i].base + P[j].base, i, j]);
    pairs.sort((x, y) => x[0] - y[0]);
    return { count, P, pairs, singles: uniq, sums: Float64Array.from(pairs, p => p[0]) };
  }
  function combos(pool, lo, hi, mid, opt) {
    opt = opt || {}; const min = opt.min || 1, max = Math.min(opt.max || MAX_SIDE, MAX_SIDE), want = opt.limit || 12, skip = opt.skip || {}, fast = !!opt.fast;
    const { count, P, pairs, sums, singles } = opt.index || buildIndex(pool);
    const seen = new Set(), res = [];
    const push = list => {
      const n = list.length; if (n < min || n > max) return; let total = 0;
      for (const i of list) { if (skip[i.id]) return; total += i.base; } if (total < lo || total > hi) return;
      for (const i of list) { let c = 0; for (const j of list) if (j === i) c++; if (c > count[i.id]) return; }
      const key = n === 1 ? list[0].id : list.map(i => i.id).sort().join(','); if (seen.has(key)) return; seen.add(key);
      res.push({ items: list, total, score: Math.abs(total - mid) / (mid || 1) + (n - 1) * .004 });
    };
    const at = v => { let a = 0, b = sums.length; while (a < b) { const m = a + b >> 1; if (sums[m] < v) a = m + 1; else b = m; } return a; };
    const near = (rest, k, f) => { if (rest <= 0) return; const c = at(rest); for (let d = c - k; d <= c + k; d++) if (d >= 0 && d < pairs.length) f(pairs[d]); };
    if (min <= 1) for (const p of singles) if (p.base >= lo && p.base <= hi) push([p]);
    if (max >= 2 && min <= 2) near(mid, fast ? 8 : 60, q => push([P[q[1]], P[q[2]]]));
    if (max >= 3 && min <= 3) for (let i = 0; i < P.length; i += fast ? 3 : 1) near(mid - P[i].base, fast ? 0 : 3, q => push([P[i], P[q[1]], P[q[2]]]));
    if (max >= 4 && !(fast && res.length >= want)) { const top = at(mid / 2 + 1), step = Math.max(1, Math.ceil(top / (fast ? 60 : 6000))); for (let i = 0; i < top; i += step) near(mid - pairs[i][0], fast ? 0 : 1, q => push([P[pairs[i][1]], P[pairs[i][2]], P[q[1]], P[q[2]]])); }
    res.sort((x, y) => x.score - y.score);
    // Spread the answers out so one item does not fill the whole list.
    const used = {}, out = [];
    for (const r of res) { const k = r.items.reduce((m, i) => i.base > m.base ? i : m).id; if ((used[k] || 0) >= 3) continue; used[k] = (used[k] || 0) + 1; out.push(r); if (out.length >= want) break; }
    return out;
  }
  const pool = (db, copies, locked) => copies.filter(c => !c.hold && !(locked && locked[c.id])).map(c => db.items[c.id]).filter(Boolean);
  const skipOf = s => { const o = {}; for (const x of s.items || []) o[typeof x === 'object' ? x.id : x] = 1; return o; };

  /* What of mine could I give for these items so I land between gain lo% and hi%? */
  function findGive(db, mine, get, lo, hi, opt) {
    const t = side(db, get, {}, true).value; if (!t) return []; const o = opt || {}, f = g => t / (1 + g / 100);
    return combos(o.index ? null : pool(db, mine, o.locked), f(hi), f(lo), f((lo + hi) / 2), { ...o, skip: skipOf(get) });
  }
  /* What of theirs should I ask for? */
  function findGet(db, theirs, give, lo, hi, opt) {
    const t = side(db, give, {}, false).value; if (!t) return []; const f = g => t * (1 + g / 100);
    return combos(pool(db, theirs), f(lo), f(hi), f((lo + hi) / 2), { ...opt, skip: skipOf(give) });
  }

  const parseAd = a => ({ id: a[0], ts: a[1] * 1000, uid: a[2], name: a[3], offer: { items: ((a[4] && a[4].items) || []).map(String), robux: (a[4] && a[4].robux) || 0 },
    want: { items: ((a[5] && a[5].items) || []).map(String), tags: ((a[5] && a[5].tags) || []).map(t => TAGS[t]).filter(Boolean) } });

  function matchAd(db, ad, mine, o) {
    const own = {}; for (const c of mine) if (!c.hold && !(o.locked && o.locked[c.id])) own[c.id] = (own[c.id] || 0) + 1;
    const watched = ad.offer.items.filter(i => o.watch && o.watch[i]);
    const left = { ...own }, have = ad.want.items.filter(i => left[i] ? left[i]-- : 0);
    const base = { ad, watched, have };
    if (!ad.offer.items.some(i => db.items[i]) && !ad.offer.robux) return null;
    if (ad.want.items.length && have.length === ad.want.items.length) return { ...base, kind: 'exact', give: { items: have, robux: 0 }, ev: evaluate(db, { items: have }, ad.offer, o.cfg) };
    const t = ad.want.tags, kinds = ['upgrade', 'downgrade', 'any'].filter(k => t.includes(k) || k === 'any' && (t.includes('demand') || t.includes('rap') || t.includes('adds')));
    if (mine.length && kinds.length && !ad.offer.items.some(i => !db.items[i])) {
      const n = ad.offer.items.length, R = { ...DEFAULTS.ranges, ...(o.cfg && o.cfg.ranges) }; let best = null;
      for (const k of kinds) {
        const lim = k === 'upgrade' ? { min: 1, max: n - 1 } : k === 'downgrade' ? { min: n + 1, max: 4 } : { min: 1, max: 4 };
        if (lim.max < lim.min || lim.max < 1) continue;
        for (const c of findGive(db, mine, ad.offer, R[k][0], R[k][1], { ...lim, limit: 4, locked: o.locked, index: o.index, fast: true })) {
          const give = { items: c.items.map(i => i.id), robux: 0 }, ev = evaluate(db, give, ad.offer, o.cfg);
          if (!best || ev.adjPct > best.ev.adjPct) best = { ...base, kind: 'idea', tag: k, give, ev };
        }
      }
      if (best) return best;
    }
    if (have.length) return { ...base, kind: 'part', give: { items: have, robux: 0 }, ev: evaluate(db, { items: have }, ad.offer, o.cfg) };
    if (watched.length) return { ...base, kind: 'watch', give: { items: [], robux: 0 }, ev: evaluate(db, { items: [] }, ad.offer, o.cfg) };
    return null;
  }

  /* Would the other person say yes? A rough guess from what they would gain, used only to sort offers. It is not a measured chance. */
  function appeal(db, give, get, o) {
    o = o || {}; const e = evaluate(db, { items: get }, { items: give }), top = l => l.reduce((m, i) => i.base > (m ? m.base : -1) ? i : m, null), a = top(e.give.items), b = top(e.get.items), want = new Set(o.want || []), hit = give.find(i => want.has(i)), why = [], parts = [], t = o.tags || [];
    const add = (k, v, text, say) => { if (Math.abs(v) >= .05) parts.push({ k, v, text }); if (say) why.push(say); };
    add('want', hit ? 2.6 : 0, hit ? 'Asked for your ' + db.items[hit].name : '', hit ? (o.src === 'sent' ? 'They already asked for your ' : 'They want your ') + db.items[hit].name : '');
    if (get.length > give.length) add('shape', 1.6, get.length + ' items into ' + give.length, 'They turn ' + get.length + ' items into ' + (give.length === 1 ? '1 bigger one' : give.length)); else if (get.length < give.length) add('shape', -1.8, 'They get smaller items');
    if (t.includes('upgrade') && get.length > give.length || t.includes('downgrade') && get.length < give.length) add('tag', 1.6, 'Fits what their ad asks for'); else if (t.includes('any')) add('tag', .5, 'Open to any offer');
    if (a && b && a.demand >= 0 && b.demand >= 0) { const d = b.demand - a.demand; add('demand', Math.max(-2, Math.min(2, d)) * .8, d > 0 ? 'Your item has better demand' : 'Your item has less demand', d > 0 ? 'Your item has better demand' : ''); }
    add('rap', Math.max(-1.5, Math.min(1.5, e.rapPct / 8)), e.rapPct >= 0 ? 'They gain RAP' : 'They lose RAP', e.rapPct >= 3 ? 'They gain RAP' : ''); add('ask', -Math.max(0, -e.pct) * .22, 'They give up ' + Math.max(0, -e.pct).toFixed(1) + '% value');
    if (o.src === 'sent' || o.src === 'ad') add('live', .9, o.src === 'sent' ? 'They sent you a trade' : 'They are posting ads');
    const s = parts.reduce((x, p) => x + p.v, 0), key = learnKey(give, get, e.get.value ? (e.give.value - e.get.value) / e.get.value * 100 : 0), odds = learned(1 / (1 + Math.exp(2.4 - s)), key, o.learn);
    return { s, odds, why, parts, key };
  }
  /* What your own sent offers say. Offers are grouped by shape and size of win; the more you send, the more your real results replace the guess. */
  const learnKey = (give, get, pct) => (get.length > give.length ? 'split' : get.length < give.length ? 'up' : 'even') + (pct < 4 ? 'S' : pct < 9 ? 'M' : 'L');
  const learned = (guess, key, L) => { const r = L && L[key]; return r && r.n ? (guess * 8 + r.y) / (8 + r.n) : guess; };
  function learn(log) { const L = {}; for (const x of log) { if (x.state === 'waiting') continue; const r = L[x.key] || (L[x.key] = { y: 0, n: 0 }); r.n++; r.y += x.state === 'yes' ? 1 : x.state === 'counter' ? .5 : 0; } return L; }
  /* The most profitable offer worth sending this person: always a win for you, never projected, ranked by profit times how likely they are to want it. */
  function plan(db, mine, theirs, o) {
    const c = { ...DEFAULTS, ...o.cfg }, lo = Math.max(1, c.winPct), hi = Math.max(lo + 7, 10), good = i => !i.proj && i.trend !== 0 && i.demand !== 0;
    const M = pool(db, mine, o.locked).filter(i => i.base > 0), T = pool(db, theirs).filter(i => i.base > 0 && good(i)); if (!M.length || !T.length) return null;
    const mi = o.index || buildIndex(M), ti = buildIndex(T), want = new Set(o.want || []), seen = new Set(); let best = null;
    const own = {}; for (const i of M) own[i.id] = (own[i.id] || 0) + 1;
    const rapOnly = s => s.value ? s.items.filter(i => i.value == null).reduce((t, i) => t + i.base, 0) / s.value : 0;
    const test = (give, get) => {
      const k = [...give].sort() + '|' + [...get].sort(); if (seen.has(k) || get.some(i => give.includes(i))) return; seen.add(k);
      const e = evaluate(db, { items: give }, { items: get }, c); if (e.verdict !== 'win' || e.pct < lo || e.pct > hi + 1) return;
      if (rapOnly(e.get) > Math.max(.5, rapOnly(e.give))) return; // do not swap a real value for a price anyone can push up
      const p = appeal(db, give, get, o), rate = e.diff * p.odds; if (!best || rate > best.rate) best = { give, get, gain: e.diff, pct: e.pct, odds: p.odds, why: p.why, rate };
    };
    const ask = (give, max) => { const v = give.reduce((t, i) => t + db.items[i].base, 0), skip = {}; for (const i of give) skip[i] = 1; for (const g of [lo + .5, (lo + hi) / 2]) for (const r of combos(null, v * (1 + lo / 100), v * (1 + hi / 100), v * (1 + g / 100), { index: ti, fast: true, limit: 4, max, skip })) test(give, r.items.map(i => i.id)); };
    for (const s of o.asked || []) { const n = {}; if (s.length && s.every(i => (n[i] = (n[i] || 0) + 1) <= (own[i] || 0))) ask(s, 4); }
    const singles = [...mi.singles].sort((a, b) => want.has(b.id) - want.has(a.id) || b.base - a.base).slice(0, 24); for (const i of singles) ask([i.id], 4);
    for (const t of ti.singles.slice(0, 12)) for (const r of combos(null, t.base / (1 + hi / 100), t.base / (1 + lo / 100), t.base / (1 + (lo + 1) / 100), { index: mi, fast: true, min: 2, max: 4, limit: 3, skip: { [t.id]: 1 } })) test(r.items.map(i => i.id), [t.id]);
    return best;
  }


  function normTrade(db, d, me, status) {
    const s = o => ({ uid: o?.user?.id, name: o?.user?.name || '', display: o?.user?.displayName || o?.user?.name || '', robux: o?.robux || 0,
      items: (o?.items || []).map(i => ({ id: i.itemTarget ? resolveId(db, i.itemTarget.itemType, i.itemTarget.targetId) : String(i.assetId || i.id || '0'), name: i.itemName || i.name || '', serial: i.serialNumber || null, rap: i.recentAveragePrice || 0 })) });
    let a = s(d.participantAOffer), b = s(d.participantBOffer);
    if (String(b.uid) === String(me)) [a, b] = [b, a];
    else if (String(a.uid) !== String(me)) throw new Error('This trade does not list your account.');
    return { id: d.tradeId || d.id, created: d.created || null, expires: d.expiration || null, status: status || d.status, partner: { id: b.uid, name: b.name, display: b.display }, give: { items: a.items, robux: a.robux }, get: { items: b.items, robux: b.robux } };
  }

  /* A trade where one side is worth next to nothing is a gift, a sale or a move between accounts, not a trade to learn from. */
  const oneSided = x => Math.min(x.gave, x.got) < .15 * Math.max(x.gave, x.got), counts = x => x.count ?? !oneSided(x);
  function ledgerStats(rows, since) {
    const r = rows.filter(x => (!since || x.ts >= since) && counts(x)), s = { n: r.length, wins: 0, losses: 0, net: 0, gave: 0, got: 0, approx: 0, best: null, worst: null };
    for (const x of r) { const d = x.got - x.gave; s.net += d; s.gave += x.gave; s.got += x.got; if (d > 0) s.wins++; if (d < 0) s.losses++; if (x.approx) s.approx++; if (!s.best || d > s.best.d) s.best = { d, x }; if (!s.worst || d < s.worst.d) s.worst = { d, x }; }
    s.rate = r.length ? s.wins / r.length * 100 : 0; s.pct = s.gave ? s.net / s.gave * 100 : 0; return s;
  }
  function valueChanges(oldDb, db) {
    const out = []; for (const id in db.items) { const a = oldDb.items[id], b = db.items[id]; if (!a) continue;
      if (a.value !== b.value) out.push({ id, field: 'value', from: a.value ?? a.rap, to: b.value ?? b.rap });
      if (a.demand !== b.demand && b.demand >= 0) out.push({ id, field: 'demand', from: a.demand, to: b.demand });
      if (!a.proj && b.proj) out.push({ id, field: 'projected', from: 0, to: 1 }); } return out;
  }
  function search(db, q, limit) {
    q = q.trim().toLowerCase(); if (!q) return []; const r = [];
    for (const id in db.items) { const i = db.items[id], n = i.name.toLowerCase(), a = i.acr.toLowerCase();
      const s = a === q ? 0 : id === q ? 0 : n === q ? 1 : a && a.startsWith(q) ? 2 : n.startsWith(q) ? 3 : n.includes(' ' + q) ? 4 : n.includes(q) ? 5 : q.split(/\s+/).every(w => n.includes(w)) ? 6 : -1;
      if (s >= 0) r.push([s, -i.base, i]); }
    return r.sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, limit || 20).map(x => x[2]);
  }
  return { MAX_SIDE, FEE, DEMAND, TREND, TAGS, DEFAULTS, parseItems, resolveId, worth, side, evaluate, pool, buildIndex, combos, findGive, findGet, parseAd, matchAd, appeal, plan, learn, learnKey, learned, normTrade, ledgerStats, oneSided, counts, valueChanges, search, pct };
});
