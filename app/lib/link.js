'use strict';
/* Runs only on Roblox's trade page, and only when Tradefloor opened it.
   Every trade is signed with a key that exists only on this computer, so no other site or link can fill in a trade for you. */
(async () => {
  const m = /^#tf=([\w-]+)\.([0-9a-f]{64})$/.exec(location.hash); if (!m) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  let bar; const say = (text, color) => { if (!bar) { bar = document.createElement('div'); bar.id = 'tradefloor-link'; bar.setAttribute('role', 'status'); bar.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:70px;transform:translateX(-50%);max-width:min(560px,90vw);padding:13px 20px;border-radius:14px;background:#0C0D11;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px #000a;pointer-events:none'; } bar.style.color = color; bar.style.border = '2px solid ' + color; bar.textContent = text; (document.body || document.documentElement).append(bar); };
  let job; try {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TF_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('HMAC', key, Uint8Array.from(m[2].match(/../g), h => parseInt(h, 16)), new TextEncoder().encode(m[1]))) return;
    job = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); if (Math.abs(Date.now() - job.t) > 180000) return;
  } catch { return; }
  if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r, { once: true }));
  say('Tradefloor is putting your items in…', '#FFFFFF');
  let r; try { r = await fill(job); } catch { r = { state: 'failed', why: 'page' }; }
  if (r.state === 'ready') say('Items are in. Check them, then press Make Offer.', '#3BE386');
  else { const gone = (r.missing || []).map(x => [...job.give, ...job.get].find(y => y.id === x.id)?.name).filter(Boolean); say(gone.length ? gone.join(' and ') + (gone.length > 1 ? ' are' : ' is') + ' no longer available, so nothing was added. Press Skip in Tradefloor.' : 'The items could not be added. Add them yourself, or press Skip in Tradefloor.', '#FF6275'); }
  setTimeout(() => bar?.remove(), 15000);
})();
