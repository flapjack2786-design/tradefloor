'use strict';
const fs = require('fs'), path = require('path');
/* Small JSON files, written to a temp file first so a crash can't leave a half-saved one. */
module.exports = dir => {
  fs.mkdirSync(dir, { recursive: true }); const mem = {}, timers = {};
  const file = n => path.join(dir, n + '.json');
  const flush = n => { clearTimeout(timers[n]); delete timers[n]; const t = file(n) + '.tmp'; fs.writeFileSync(t, JSON.stringify(mem[n])); fs.renameSync(t, file(n)); };
  return {
    get(n, d) { if (!(n in mem)) { try { mem[n] = JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') try { fs.renameSync(file(n), file(n) + '.damaged'); } catch {} mem[n] = d; } } return mem[n]; },
    set(n, v) { mem[n] = v; if (!timers[n]) timers[n] = setTimeout(() => flush(n), 400); return v; },
    flushAll() { for (const n in timers) flush(n); },
  };
};
