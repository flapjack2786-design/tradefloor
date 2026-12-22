'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const VER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, FILE = /^(?:[A-Za-z0-9_-]+\/){0,4}[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/, REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const read = dir => { try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); return { bad: {}, tries: {}, ...s }; } catch { return { bad: {}, tries: {} }; } };
const write = (dir, s) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, 'state.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(s)); fs.renameSync(f + '.tmp', f); };
function check(m) {
  if (!m || typeof m !== 'object' || !VER.test(m.version) || !m.files || typeof m.files !== 'object') throw new Error('The update list is not valid.');
  const k = Object.keys(m.files); if (!k.length || k.length > 300) throw new Error('The update list is not valid.'); let n = 0;
  for (const f of k) { const x = m.files[f]; if (!FILE.test(f) || !/^[0-9a-f]{64}$/.test(x?.sha256) || !(x.size >= 0)) throw new Error('The update lists a file that is not allowed.'); n += x.size; }
  if (n > 40e6) throw new Error('The update is too big.'); for (const f of ['main.js', 'package.json', 'preload.js', 'ui/index.html']) if (!m.files[f]) throw new Error('The update is missing ' + f + '.'); return m;
}
function intact(d) { try { const m = check(JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8'))); for (const f in m.files) if (sha(fs.readFileSync(path.join(d, f))) !== m.files[f].sha256) return false; return m; } catch { return false; } }
function choose(dir, own) {
  const s = read(dir); let l = []; try { l = fs.readdirSync(dir).filter(v => VER.test(v) && newer(v, own) && !s.bad[v]).sort((a, b) => newer(a, b) ? -1 : 1); } catch {}
  for (const v of l) { const d = path.join(dir, v); if ((s.tries[v] || 0) >= 3 || intact(d).version !== v) { drop(dir, v, 'Did not start or was damaged', (s.tries[v] || 0) < 3); continue; } s.tries[v] = (s.tries[v] || 0) + 1; write(dir, s); return { version: v, dir: d }; }
  return {};
}
function drop(dir, v, why, retry) { const s = read(dir); if (!retry) s.bad[v] = { at: Date.now(), why: why.slice(0, 600) }; delete s.tries[v]; write(dir, s); try { fs.rmSync(path.join(dir, v), { recursive: true, force: true }); } catch {} }
function seen(dir, v) { if (!v) return; const s = read(dir); s.tries[v] = 0; write(dir, s); }
function good(dir, v) { const s = read(dir); s.good = v; write(dir, s); try { for (const o of fs.readdirSync(dir)) if (VER.test(o) && newer(v, o) && o !== s.prev) fs.rmSync(path.join(dir, o), { recursive: true, force: true }); } catch {} }

/* Finds and downloads an update. Files that did not change are copied from the running version. */
async function fetchUpdate({ repo, dir, running, runningDir, engine, get }) {
  if (!REPO.test(repo)) throw new Error('Type the update source like name/tradefloor.'); const base = 'https://raw.githubusercontent.com/' + repo + '/main/';
  const m = check(JSON.parse((await get(base + 'latest.json?t=' + Date.now())).toString('utf8'))), s = read(dir);
  if (!newer(m.version, running)) return { state: 'current' }; if (s.bad[m.version]) return { state: 'current', skipped: m.version };
  if (m.engine && +m.engine > engine) return { state: 'engine', version: m.version };
  const to = path.join(dir, m.version); if (fs.existsSync(to)) { if (intact(to).version === m.version) return { state: 'ready', version: m.version, notes: m.notes }; fs.rmSync(to, { recursive: true, force: true }); }
  const tmp = path.join(dir, 'tmp'); fs.rmSync(tmp, { recursive: true, force: true });
  for (const f in m.files) { let b = null; try { b = fs.readFileSync(path.join(runningDir, f)); if (sha(b) !== m.files[f].sha256) b = null; } catch { b = null; }
    if (!b) { b = await get(base + 'app/' + f + '?v=' + m.version); if (b.length !== m.files[f].size || sha(b) !== m.files[f].sha256) throw new Error('A file did not match its check, so nothing was changed.'); }
    const o = path.join(tmp, f); fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, b); }
  fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(m)); fs.renameSync(tmp, to); return { state: 'ready', version: m.version, notes: m.notes };
}
module.exports = { newer, check, choose, drop, seen, good, intact, fetchUpdate, sha, REPO, FILE };
