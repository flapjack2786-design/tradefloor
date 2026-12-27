'use strict';
/* Finds the Roblox extensions you already use in Chrome, so the app's Roblox page can have them too.
   From Chrome's files it reads profile names, which extensions are on, and where they live. Nothing else is kept or sent anywhere. */
const fs = require('fs'), path = require('path'), os = require('os');
const home = os.homedir(), DATA = { win32: path.join(process.env.LOCALAPPDATA || home, 'Google', 'Chrome', 'User Data'), darwin: path.join(home, 'Library/Application Support/Google/Chrome') }[process.platform] || path.join(home, '.config/google-chrome');
const DIR = /^(Default|Profile \d+)$/, ID = /^[a-p]{32}$/, json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const newest = (a, b) => { const x = a.split(/[._]/).map(Number), y = b.split(/[._]/).map(Number); for (let i = 0; i < 5; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; };
/* Only extensions made for Roblox. One that can run on every site stays out of the page that holds your login. */
const forRoblox = m => { const hosts = [...(m.host_permissions || []), ...(m.permissions || []), ...(m.content_scripts || []).flatMap(c => c.matches || [])].filter(x => typeof x === 'string' && /:\/\/|^<all_urls>$/.test(x)); return hosts.some(h => /\/\/([\w*-]+\.)*roblox\.com\//.test(h)) && !hosts.some(h => h === '<all_urls>' || /^(\*|https?):\/\/\*\//.test(h)); };
function title(dir, m) { const k = /^__MSG_(\w+)__$/.exec(m.name || ''); if (!k) return String(m.name || 'Extension'); const t = json(path.join(dir, '_locales', m.default_locale || 'en', 'messages.json')) || {}, x = Object.keys(t).find(n => n.toLowerCase() === k[1].toLowerCase()); return String(t[x]?.message || 'Extension'); }
function find(data, dir) {
  const base = path.join(data, dir), known = {}, out = []; for (const f of ['Preferences', 'Secure Preferences']) for (const [id, s] of Object.entries(json(path.join(base, f))?.extensions?.settings || {})) known[id] = { ...known[id], ...s };
  const off = s => !!s && (s.state === 0 || (Array.isArray(s.disable_reasons) ? s.disable_reasons.length > 0 : !!s.disable_reasons));
  const add = (id, p) => { const m = json(path.join(p, 'manifest.json')); if (!m || !forRoblox(m)) return; const name = title(p, m).slice(0, 50); if (name !== 'Tradefloor Link') out.push({ id, name, path: p, version: String(m.version || '') }); };
  let ids = []; try { ids = fs.readdirSync(path.join(base, 'Extensions')).filter(x => ID.test(x)); } catch {}
  for (const id of ids) { if (off(known[id])) continue; let v = []; try { v = fs.readdirSync(path.join(base, 'Extensions', id)).filter(x => /^\d/.test(x)).sort(newest); } catch {} if (v[0]) add(id, path.join(base, 'Extensions', id, v[0])); }
  for (const [id, s] of Object.entries(known)) if (!ids.includes(id) && !off(s) && typeof s.path === 'string' && path.isAbsolute(s.path)) add(id, s.path); // ones you added yourself with Load unpacked
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
module.exports = { DATA, find, forRoblox,
  profiles(data = DATA) { const p = json(path.join(data, 'Local State'))?.profile || {}; return Object.entries(p.info_cache || {}).filter(([d]) => DIR.test(d)).map(([dir, x]) => ({ dir, name: String(x.name || x.gaia_name || dir).slice(0, 40), last: p.last_used === dir, list: find(data, dir) })); },
  /* The one you picked, or else the one with the most Roblox extensions. */
  choose: (ps, want) => ps.find(p => p.dir === want) || [...ps].sort((a, b) => b.list.length - a.list.length || b.last - a.last)[0] || null,
};
