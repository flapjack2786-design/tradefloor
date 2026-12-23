'use strict';
/* Every network call the app makes is in this file.
   It only reads. There is no call here that sends, accepts, declines or counters a trade, buys, or posts.
   The two POSTs below are lookups Roblox only offers as POST (prices, usernames). */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GAP = { 'api.rolimons.com': 1200, 'www.rolimons.com': 1500, 'trades.roblox.com': 350, 'catalog.roblox.com': 700, 'thumbnails.roblox.com': 150, 'users.roblox.com': 200 };
const READ_POSTS = new Set(['https://catalog.roblox.com/v1/catalog/items/details', 'https://users.roblox.com/v1/usernames/users']);
class ApiError extends Error { constructor(m, status, host) { super(m); this.status = status; this.host = host; } }

module.exports = fetcher => {
  const lanes = {}, health = {}; let csrf = '';
  const nice = h => h.includes('rolimons') ? "Rolimon's" : 'Roblox';
  function lane(host, fn) {
    const l = lanes[host] ||= { tail: Promise.resolve(), until: 0 };
    const p = l.tail.then(async () => { const w = l.until - Date.now(); if (w > 0) await sleep(w); l.until = Date.now() + (GAP[host] ?? 200); });
    l.tail = p.catch(() => {}); return p.then(fn);
  }
  async function req(url, o = {}, tries = 0) {
    const u = new URL(url), host = u.host; if (!(host in GAP)) throw new ApiError('Blocked address: ' + host, 0, host);
    if (o.method === 'POST' && !READ_POSTS.has(u.origin + u.pathname)) throw new ApiError('Tradefloor does not make changes on Roblox.', 0, host);
    const headers = { ...(o.body ? { 'content-type': 'application/json' } : {}), ...(o.method === 'POST' && csrf ? { 'x-csrf-token': csrf } : {}) };
    let r; const stop = new AbortController(), timer = setTimeout(() => stop.abort(), o.timeout || 20000);
    try {
      r = await lane(host, () => fetcher(url, { method: o.method || 'GET', headers, body: o.body ? JSON.stringify(o.body) : undefined, auth: host.endsWith('roblox.com'), signal: stop.signal }));
      if (r.status === 403 && o.method === 'POST' && r.headers.get('x-csrf-token') && !o.retried) { csrf = r.headers.get('x-csrf-token'); return req(url, { ...o, retried: true }, tries); }
      if (r.status === 429 || r.status >= 500) {
        const wait = Math.min(60, +r.headers.get('retry-after') || 5 * 2 ** tries) * 1000; lanes[host].until = Date.now() + wait;
        health[host] = { ok: false, at: Date.now(), msg: r.status === 429 ? nice(host) + ' asked the app to slow down' : nice(host) + ' is having trouble (' + r.status + ')' };
        if (tries < 2 && wait <= 20000) return req(url, o, tries + 1);
      }
      if (!r.ok) throw new ApiError(r.status === 401 ? 'Sign in to Roblox to see this.' : r.status === 429 ? nice(host) + ' asked the app to slow down. It will try again shortly.' : r.status >= 500 ? nice(host) + ' is having trouble right now.' : nice(host) + ' answered with error ' + r.status + '.', r.status, host);
      const body = o.text ? await r.text() : await r.json(); health[host] = { ok: true, at: Date.now() }; return body;
    } catch (e) {
      if (e instanceof ApiError) { if (e.status !== 401) health[host] = { ok: false, at: Date.now(), msg: e.message }; throw e; }
      const m = e.name === 'AbortError' ? nice(host) + ' took too long to answer.' : "Can't reach " + nice(host) + '. Check your internet.'; health[host] = { ok: false, at: Date.now(), msg: m }; throw new ApiError(m, 0, host);
    } finally { clearTimeout(timer); }
  }
  /* Reads "var name = {...};" out of a Rolimon's page by matching brackets, never by running it. */
  function pageVar(html, name) {
    const m = new RegExp('var\\s+' + name + '\\s*=\\s*').exec(html); if (!m) return null; let i = m.index + m[0].length, s = i, d = 0, q = false;
    for (; i < html.length; i++) { const c = html[i]; if (q) { if (c === '\\') i++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === '{' || c === '[') d++; else if (c === '}' || c === ']') { if (--d === 0) { i++; break; } } else if (d === 0) return null; }
    try { return JSON.parse(html.slice(s, i)); } catch { return null; }
  }
  const T = 'https://trades.roblox.com', R = 'https://api.rolimons.com';
  return {
    health, pageVar, req,
    items: async () => { const v2 = await req(R + '/items/v2/itemdetails'); if (!v2.items) throw new ApiError("Rolimon's changed its value list.", 0, R); return [v2, await req(R + '/items/v3/itemdetails').catch(() => null)]; },
    ads: async () => (await req(R + '/tradeads/v1/getrecentads')).trade_ads || [],
    inventory: id => req(R + '/players/v1/playerassets/' + (+id)),
    itemPage: async (id, bundle) => { const h = await req('https://www.rolimons.com/' + (bundle ? 'bundle/' : 'item/') + (+id), { text: true, timeout: 40000 }); return { history: pageVar(h, 'history_data'), sales: pageVar(h, 'sales_data'), owners: pageVar(h, 'bc_copies_data') }; },
    me: () => req('https://users.roblox.com/v1/users/authenticated'),
    findUser: async n => (await req('https://users.roblox.com/v1/usernames/users', { method: 'POST', body: { usernames: [n], excludeBannedUsers: false } })).data?.[0] || null,
    user: id => req('https://users.roblox.com/v1/users/' + (+id)),
    inboundCount: async () => (await req(T + '/v1/trades/inbound/count')).count,
    trades: (type, cursor) => { if (!['Inbound', 'Outbound', 'Completed', 'Inactive'].includes(type)) throw new Error('Unknown list'); return req(T + '/v1/trades/' + type + '?limit=25&sortOrder=Desc' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')); },
    trade: id => req(T + '/v2/trades/' + (+id)),
    canTrade: id => req(T + '/v2/users/' + (+id) + '/can-trade-with'),
    prices: async list => { const r = await req('https://catalog.roblox.com/v1/catalog/items/details', { method: 'POST', body: { items: list.slice(0, 120).map(i => ({ itemType: i.type === 'Bundle' || i.bundleId ? 'Bundle' : 'Asset', id: +(i.bundleId || i.id) })) } }); return r.data || []; },
    thumbs: async (ids, bundle) => (await req(bundle ? 'https://thumbnails.roblox.com/v1/bundles/thumbnails?bundleIds=' + ids.join(',') + '&size=420x420&format=Png' : 'https://thumbnails.roblox.com/v1/assets?assetIds=' + ids.join(',') + '&size=420x420&format=Png')).data || [],
  };
};
module.exports.ApiError = ApiError;
