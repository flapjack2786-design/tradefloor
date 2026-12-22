'use strict';
const fs = require('fs'), path = require('path'), { writeSafe } = require('./files.js');
/* Small JSON files. A failed save is kept in memory and tried again; it never stops the app. */
module.exports = (dir, report = () => {}) => {
  fs.mkdirSync(dir, { recursive: true }); const mem = {}, timers = {}, fails = {}; const file = n => path.join(dir, n + '.json');
  const later = (n, ms) => { if (!timers[n]) timers[n] = setTimeout(() => flush(n), ms); };
  function flush(n) { clearTimeout(timers[n]); delete timers[n]; const r = writeSafe(file(n), JSON.stringify(mem[n]) ?? 'null'); if (r === true) { fails[n] = 0; return; } fails[n] = (fails[n] || 0) + 1; if (fails[n] === 5) report('Saving ' + n, r); if (fails[n] < 40) later(n, 3000); }
  return {
    get(n, d) { if (!(n in mem)) { try { mem[n] = JSON.parse(fs.readFileSync(file(n), 'utf8')) ?? d; } catch (e) { if (e instanceof SyntaxError) try { fs.renameSync(file(n), file(n) + '.damaged'); } catch {} mem[n] = d; } } return mem[n]; },
    set(n, v) { mem[n] = v; later(n, 400); return v; }, flushAll() { for (const n of Object.keys(timers)) flush(n); },
  };
};
