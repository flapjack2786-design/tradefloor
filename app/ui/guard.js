'use strict';
/* Any error on this screen goes to the problem log in Settings, so it can be fixed instead of disappearing. */
(() => { const seen = new Set(), send = (where, text) => { const k = where + text; if (seen.has(k) || seen.size > 40) return; seen.add(k); try { window.tf?.call('problem', { where, text }); } catch {} };
  addEventListener('error', e => { if (e.message && !/ResizeObserver/.test(e.message)) send('error', (e.error?.stack || e.message) + ''); }); addEventListener('unhandledrejection', e => { if (!e.reason?.error) send('promise', (e.reason?.stack || e.reason) + ''); }); window.__problem = send; })();
