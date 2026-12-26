'use strict';
/* Opens trades in your own Chrome, in the profile you pick. Reads only the profile names from Chrome, nothing else. */
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), { spawn } = require('child_process');
const env = process.env, home = os.homedir();
const APPS = { win32: [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')), darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')] }[process.platform] || ['/usr/bin/google-chrome'];
const DATA = { win32: path.join(env.LOCALAPPDATA || home, 'Google', 'Chrome', 'User Data'), darwin: path.join(home, 'Library/Application Support/Google/Chrome') }[process.platform] || path.join(home, '.config/google-chrome');
const DIR = /^(Default|Profile \d+)$/;
module.exports = { APPS, DATA,
  info(data = DATA, apps = APPS) {
    const exe = apps.find(p => fs.existsSync(p)) || null; let profiles = [], last = '';
    try { const p = JSON.parse(fs.readFileSync(path.join(data, 'Local State'), 'utf8')).profile || {}; profiles = Object.entries(p.info_cache || {}).filter(([d]) => DIR.test(d)).map(([dir, x]) => ({ dir, name: String(x.name || x.gaia_name || dir).slice(0, 40) })); last = profiles.some(x => x.dir === p.last_used) ? p.last_used : profiles[0]?.dir || ''; } catch {}
    return { exe, profiles, last };
  },
  /* Writes the small Chrome extension next to your data, with a key made for this computer. */
  prepare(from, fillFile, to, key) {
    fs.mkdirSync(to, { recursive: true }); const put = (n, b) => { const f = path.join(to, n); try { if (fs.readFileSync(f, 'utf8') === b) return; } catch {} fs.writeFileSync(f, b); };
    put('manifest.json', fs.readFileSync(path.join(from, 'link-manifest.json'), 'utf8')); put('link.js', fs.readFileSync(path.join(from, 'link.js'), 'utf8')); put('fill.js', fs.readFileSync(fillFile, 'utf8')); put('key.js', 'const TF_KEY = ' + JSON.stringify(key) + ';\n');
  },
  sign(job, key) { const p = Buffer.from(JSON.stringify({ ...job, t: Date.now() })).toString('base64url'); return '#tf=' + p + '.' + crypto.createHmac('sha256', key).update(p).digest('hex'); },
  args: (dir, url) => [...(DIR.test(dir || '') ? ['--profile-directory=' + dir] : []), url],
  open(exe, dir, url) { return new Promise((ok, no) => { const c = spawn(exe, module.exports.args(dir, url), { detached: true, stdio: 'ignore' }); c.once('error', () => no(new Error('Chrome did not open.'))); c.once('spawn', () => { c.unref(); ok(true); }); }); },
};
