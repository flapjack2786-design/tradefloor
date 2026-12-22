'use strict';
/* Starts the newest good version. Updates live next to your data, so the installed app is never touched and is always
   there to fall back on. A version that crashes on start is dropped and never tried again. */
const { app } = require('electron'), path = require('path'), fs = require('fs');
app.setName('Tradefloor'); if (process.env.TF_DATA) app.setPath('userData', process.env.TF_DATA);
if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  const U = require('./lib/updates.js'), dir = path.join(app.getPath('userData'), 'updates'), own = require('./package.json').version, pick = U.choose(dir, own);
  let done = !pick.dir;
  const fail = why => { if (done) return; done = true; U.drop(dir, pick.version, String(why?.stack || why)); app.relaunch(); app.exit(1); };
  if (pick.dir) { process.on('uncaughtException', fail); process.on('unhandledRejection', fail); }
  const slow = pick.dir && setTimeout(() => fail('The window never finished loading'), +process.env.TF_SLOW || 45000);
  globalThis.__tfBoot = { version: pick.version || own, dir, fail,
    loaded() { clearTimeout(slow); if (!done) setTimeout(() => { if (done) return; done = true; U.good(dir, pick.version); process.off('uncaughtException', fail); process.off('unhandledRejection', fail); }, 12000); U.seen(dir, pick.version); } };
  try { require(path.join(pick.dir || __dirname, 'main.js')); } catch (e) { if (pick.dir) fail(e); else throw e; }
}
