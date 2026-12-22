'use strict';
/* Windows lets antivirus or a backup tool hold a file for a moment, and a rename during that moment fails.
   These helpers wait and try again instead of throwing. */
const fs = require('fs'), BUSY = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY', 'EMFILE']);
const nap = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), wait = ms => new Promise(r => setTimeout(r, ms));
function writeSafe(file, data, opt) {
  const tmp = file + '.tmp'; let err;
  for (let i = 0; i < 4; i++) { try { fs.writeFileSync(tmp, data, opt); fs.renameSync(tmp, file); return true; } catch (e) { err = e; if (!BUSY.has(e.code)) break; nap(15 * (i + 1)); } }
  try { fs.writeFileSync(file, data, opt); fs.rmSync(tmp, { force: true }); return true; } catch (e) { return e || err; }
}
async function moveSafe(from, to) { for (let i = 0; ; i++) try { fs.renameSync(from, to); return; } catch (e) { if (i > 14 || !BUSY.has(e.code)) throw e; await wait(200 + i * 100); } }
module.exports = { writeSafe, moveSafe, BUSY };
