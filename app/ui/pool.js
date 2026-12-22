'use strict';
/* The pool: a trade as liquid metal. Each item is a mass whose size is its value. Your side is on the left, theirs on the right.
   The difference breaks off as its own drop and drifts to whoever comes out ahead. Gold is a win, silver is fair, rust is a loss. */
const Pool = (() => {
  let cv, layer, gl, g2, pr, U = {}, W = 1, H = 1, S = 1, B = [], raf = 0, last = 0, acc = 0, t0 = performance.now(), full = true, mat = [0, 1, 0], want = [0, 1, 0], ptr = null, grab = null, hooks = {}, still = 0, shown = true, extra = null;
  const MAX = 14, calm = matchMedia('(prefers-reduced-motion: reduce)'), lively = () => full && !calm.matches;
  const VS = '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}', FS = `#version 300 es
precision highp float;out vec4 o;uniform vec2 R;uniform float T,S;uniform vec3 M;uniform vec3 B[${MAX}];uniform int N;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
vec3 field(vec2 p,float k){float s=0.;vec2 g=vec2(0);for(int i=0;i<${MAX};i++){if(i>=N)break;vec2 d=p-B[i].xy;float l=length(d)+.001,e=exp(-(l-B[i].z)/k);s+=e;g+=e*d/l;}return vec3(-k*log(s+1e-20),g/(s+1e-20));}
float env(vec3 r){float y=r.y+r.x*.18;float v=mix(.10,.44,smoothstep(-.9,.9,y));v=mix(v,.03,smoothstep(.02,-.10,y)*smoothstep(-.52,-.14,y));v+=.95*smoothstep(.30,.42,y)*smoothstep(.86,.66,y);v+=.5*smoothstep(.55,.72,r.x)*smoothstep(-.35,.1,r.y);v+=.32*smoothstep(-.62,-.8,y);return v;}
vec3 ramp(vec3 a,vec3 b,vec3 c,float v){return v<.5?mix(a,b,v*2.):mix(b,c,min(1.,(v-.5)*2.));}
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);vec3 f=field(p,19.*S);float d=f.x;vec3 bg=vec3(.137,.149,.145);
 vec3 fs=field(p-vec2(0.,16.*S),30.*S);bg*=1.-.55*exp(-max(fs.x,0.)/(26.*S));
 float th=62.*S,t=clamp(-d/th,0.,1.),e=1.-t;vec3 n=normalize(vec3(f.yz*e*e*1.25,sqrt(max(0.,1.-e*e))+.10));
 vec2 q=p/(S*78.);n.xy+=(vec2(ns(q+T*.16),ns(q+9.3-T*.13))-.5)*.34*t;n=normalize(n);
 vec3 r=reflect(vec3(0,0,-1),vec3(n.x,-n.y,n.z));float v=env(r);float gr=ns(p/(S*3.))*.6+ns(p/(S*11.))*.4;
 vec3 gold=ramp(vec3(.17,.075,.01),vec3(.86,.56,.13),vec3(1.,.95,.74),v),silv=ramp(vec3(.06,.07,.07),vec3(.55,.585,.59),vec3(1.),v),rv=vec3(mix(v,.36,.16)+(gr-.5)*.05),rust=ramp(vec3(.13,.02,.015),vec3(.80,.27,.13),vec3(1.,.80,.68),rv.x);
 vec3 c=gold*M.x+silv*M.y+rust*M.z;c*=.82+.18*smoothstep(0.,.25,t);float a=smoothstep(.8*S,-.8*S,d);o=vec4(mix(bg,c,a),1.);}`;
  function init(c, l, h) {
    cv = c; layer = l; hooks = h; gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (gl) { build(); cv.addEventListener('webglcontextlost', e => { e.preventDefault(); gl.dead = true; }); cv.addEventListener('webglcontextrestored', () => { gl.dead = false; build(); kick(); }); } else g2 = cv.getContext('2d');
    new ResizeObserver(size).observe(cv.parentElement); size(); addEventListener('focus', kick); addEventListener('blur', kick); document.addEventListener('visibilitychange', kick);
    const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.x, y: e.clientY - r.y }; };
    cv.parentElement.addEventListener('pointermove', e => { ptr = at(e); if (grab) { grab.gx = ptr.x; grab.gy = ptr.y; grab.moved += Math.abs(e.movementX) + Math.abs(e.movementY); } kick(); }, { passive: true }); cv.parentElement.addEventListener('pointerleave', () => { ptr = null; kick(); });
    layer.addEventListener('pointerdown', e => { const el = e.target.closest('[data-b]'); if (!el || e.button) return; const b = B.find(b => b.el === el); if (!b) return; const p = at(e); grab = b; b.moved = 0; b.gx = p.x; b.gy = p.y; try { cv.parentElement.setPointerCapture(e.pointerId); } catch {} kick(); });
    const up = () => { const b = grab; grab = null; if (!b) { if (!B.length && ptr && Math.hypot(ptr.x - W * .5, ptr.y - H * .54) < Math.min(H * .22, 120) + 14) hooks.idle?.(); return; } const x = b.gx, y = b.gy, out = x < 4 || y < 30 || x > W - 4 || y > H - 8 || (b.side === 'g' ? x > W * .56 : x < W * .44); if (out || b.moved < 5) hooks.remove?.(b.side, b.n); kick(); };
    cv.parentElement.addEventListener('pointerup', up); cv.parentElement.addEventListener('pointercancel', () => { grab = null; });
  }
  function build() {
    const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('Pool drawing: ' + gl.getShaderInfoLog(x)); return x; };
    pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const a = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); for (const n of ['R', 'T', 'S', 'M', 'B', 'N']) U[n] = gl.getUniformLocation(pr, n);
  }
  function size() { if (!cv) return; const r = cv.parentElement.getBoundingClientRect(); if (r.width < 20 || r.height < 20) return; const w0 = W; W = r.width; H = r.height; S = Math.min(devicePixelRatio || 1, W * H > 1.4e6 ? 1 : 1.5); cv.width = Math.round(W * S); cv.height = Math.round(H * S); if (w0 > 1) for (const b of B) b.x *= W / w0; aim(); kick(); }
  const wake = () => { still = 0; }, kick = () => { wake(); if (!raf && shown) raf = requestAnimationFrame(frame); };
  let state = { give: [], get: [] };
  /* give/get: [{ id, v, html, label }]; diff: value difference; mat: win | fair | loss | empty */
  function set(s) {
    state = s; want = s.mat === 'win' ? [1, 0, 0] : s.mat === 'loss' ? [0, 0, 1] : [0, 1, 0]; const next = [], old = B.filter(b => b.id), pick = (id, side) => { const i = old.findIndex(b => b.id === id && b.side === side); return i >= 0 ? old.splice(i, 1)[0] : null; };
    for (const side of ['g', 'r']) (side === 'g' ? s.give : s.get).forEach((it, n) => { let b = pick(it.id, side); if (!b) { const o = s.from?.id === it.id && s.from.side === side ? s.from : null; b = { id: it.id, side, r: 6, x: o ? o.x : W * (side === 'g' ? .3 : .7) + (n - 1) * 30, y: o ? o.y : H + 40, vx: 0, vy: o ? 0 : -500, el: document.createElement('button') }; b.el.className = 'mass'; b.el.dataset.b = ''; b.el.draggable = false; layer.append(b.el); } b.n = n; b.v = it.v; b.gone = false; b.el.dataset.peek = it.id; b.el.setAttribute('aria-label', it.label); b.el.classList.toggle('ghost', !!it.ghost); if (b.html !== it.html) b.el.innerHTML = b.html = it.html; next.push(b); });
    for (const b of old) b.el.remove(); B = next; if (grab && !B.includes(grab)) grab = null; extra ||= { x: W / 2, y: H * .5, vx: 0, vy: 0, r: 0 }; extra.v = Math.abs(s.diff || 0); extra.dir = Math.sign(s.diff || 0); aim(); kick();
  }
  function aim() {
    const sum = k => B.filter(b => b.side === k).reduce((s, b) => s + Math.max(b.v, 1), 0), top = Math.max(sum('g'), sum('r'), 1), big = Math.min(H * .30, W * .165), K = v => big * Math.pow(v / top, .42);
    for (const b of B) { b.tr = Math.max(34, Math.min(big, K(Math.max(b.v, 1)) * (B.filter(x => x.side === b.side).length > 2 ? .86 : 1))); b.el.style.setProperty('--d', Math.round(b.tr * 1.42) + 'px'); } if (extra) extra.tr = B.length && extra.v ? Math.max(0, Math.min(big * .55, K(extra.v) * .62)) : 0;
  }
  function step(dt) {
    let move = 0; const cy = H * .56; for (const b of B) { let ax, ay; if (grab === b) { ax = (b.gx - b.x) * 240; ay = (b.gy - b.y) * 240; } else { ax = (W * (b.side === 'g' ? .275 : .725) - b.x) * 34; ay = (cy - b.y) * 44; }
      for (const c of B) if (c !== b && c.side === b.side && grab !== b) { let dx = b.x - c.x, dy = b.y - c.y, l = Math.hypot(dx, dy); if (l < 1) { dx = b.n - c.n; dy = .3; l = 1; } const m = (b.tr + c.tr) * .93; if (l < m) { ax += dx / l * (m - l) * 130; ay += dy / l * (m - l) * 90; } }
      if (ptr && !grab && lively()) { const dx = b.x - ptr.x, dy = b.y - ptr.y, l = Math.hypot(dx, dy) + 1; if (l < b.r + 60 && l > b.r * .7) { ax -= dx / l * 160; ay -= dy / l * 160; } }
      const damp = grab === b ? 22 : 8.5; b.vx += (ax - b.vx * damp) * dt; b.vy += (ay - b.vy * damp) * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += (b.tr - b.r) * Math.min(1, dt * 7); move += Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.tr - b.r); }
    if (extra) { const tx = W * (.5 - extra.dir * .055), ty = cy - 4; extra.vx += ((tx - extra.x) * 26 - extra.vx * 7) * dt; extra.vy += ((ty - extra.y) * 26 - extra.vy * 7) * dt; extra.x += extra.vx * dt; extra.y += extra.vy * dt; extra.r += (extra.tr - extra.r) * Math.min(1, dt * 6); move += Math.abs(extra.vx) + Math.abs(extra.tr - extra.r); }
    return move;
  }
  function frame(now) {
    raf = 0; if (!shown || document.hidden) return; const live = lively(), foc = document.hasFocus(); let dt = Math.min(.05, (now - last) / 1000 || .016); last = now; let move = 0;
    if (!live) { for (let i = 0; i < 400; i++) move = step(1 / 60); mat = [...want]; } else { acc = Math.min(acc + dt, .1); while (acc >= 1 / 120) { move = step(1 / 120); acc -= 1 / 120; } for (let i = 0; i < 3; i++) { mat[i] += (want[i] - mat[i]) * Math.min(1, dt * 5); move += Math.abs(want[i] - mat[i]) * 20; } }
    const time = live ? (now - t0) / 1000 : 0, L = B.map(b => [b.x + (live ? Math.sin(time * .9 + b.n * 2) * 2 : 0), b.y + (live ? Math.cos(time * .8 + b.n) * 3 : 0), b.r]); B.forEach((b, i) => { b.el.style.transform = `translate(${L[i][0].toFixed(1)}px,${L[i][1].toFixed(1)}px) translate(-50%,-50%)`; });
    if (extra && extra.r > 2) L.push([extra.x, extra.y, extra.r]); if (!B.length) L.push([W * .5, H * .54, Math.min(H * .22, 120)], [W * .5 + Math.sin(time * .7) * 70, H * .54 + Math.cos(time * .5) * 26, 46], [W * .5 - Math.cos(time * .6) * 82, H * .54 + Math.sin(time * .8) * 30, 40]); if (ptr && live && !grab) L.push([ptr.x, ptr.y, 13]);
    if (gl && !gl.dead) { gl.viewport(0, 0, cv.width, cv.height); const a = new Float32Array(MAX * 3); L.slice(0, MAX).forEach((b, i) => { a[i * 3] = b[0] * S; a[i * 3 + 1] = b[1] * S; a[i * 3 + 2] = b[2] * S; }); gl.uniform2f(U.R, cv.width, cv.height); gl.uniform1f(U.T, time); gl.uniform1f(U.S, S); gl.uniform3fv(U.M, mat); gl.uniform3fv(U.B, a); gl.uniform1i(U.N, Math.min(L.length, MAX)); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    else if (g2) { g2.setTransform(S, 0, 0, S, 0, 0); g2.fillStyle = '#232625'; g2.fillRect(0, 0, W, H); g2.fillStyle = want[0] ? '#D9A02B' : want[2] ? '#A8482A' : '#9AA1A1'; for (const b of L) { g2.beginPath(); g2.arc(b[0], b[1], Math.max(0, b[2]), 0, 7); g2.fill(); } }
    hooks.drop?.(extra && extra.r > 24 && B.length ? extra : null); still = move < 1.5 ? still + 1 : 0; if (live && (foc || still < 30)) raf = requestAnimationFrame(frame);
  }
  return { init, set, size, kick, effects(f) { full = f; kick(); }, show(v) { shown = v; if (v) { size(); kick(); } }, at: (x, y) => { const r = cv.getBoundingClientRect(); return { x: x - r.x, y: y - r.y, side: x - r.x < r.width / 2 ? 'g' : 'r', in: x > r.x && x < r.right && y > r.y && y < r.bottom }; }, bodies: () => B.map(b => ({ id: b.id, side: b.side, x: b.x, y: b.y, r: b.r })) };
})();
