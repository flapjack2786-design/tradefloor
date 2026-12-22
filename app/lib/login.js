'use strict';
/* Keeps your Roblox login out of normal files. The login cookie lives in memory while the app runs, and the saved copy
   is locked with your computer's own keychain (Electron safeStorage). It is only ever sent to roblox.com. */
const fs = require('fs'), { writeSafe } = require('./files.js'), NAME = '.ROBLOSECURITY', URL_ = 'https://www.roblox.com';
module.exports = async (ses, box, file) => {
  let last = null; const had = fs.existsSync(file); const can = () => { try { return box.isEncryptionAvailable(); } catch { return false; } };
  const set = value => ses.cookies.set({ url: URL_, domain: '.roblox.com', path: '/', name: NAME, value, secure: true, httpOnly: true, sameSite: 'lax' });
  const drop = () => { last = null; try { fs.rmSync(file, { force: true }); } catch {} };
  const keep = v => { if (v === last) return; last = v; if (!can()) return; try { writeSafe(file, box.encryptString(v), { mode: 0o600 }); } catch {} };
  try { if (fs.existsSync(file) && can()) { const v = box.decryptString(fs.readFileSync(file)); if (v) { last = v; await set(v); } } } catch { drop(); }
  ses.cookies.on('changed', (_, c, cause, removed) => {
    if (c.name !== NAME || !/(^|\.)roblox\.com$/.test(c.domain)) return;
    if (removed) { if (cause === 'explicit' || cause === 'expired-overwrite' || cause === 'expired') setTimeout(async () => { try { if (!(await ses.cookies.get({ url: URL_, name: NAME })).length) drop(); } catch {} }, 300); return; }
    if (c.value) { keep(c.value); if (c.expirationDate) set(c.value).then(() => ses.cookies.flushStore()).catch(() => {}); }
  });
  return { drop, can, had };
};
