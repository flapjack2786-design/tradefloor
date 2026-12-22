'use strict';
/* The floor behind everything. Its colour follows the trade you are looking at, and every new ad runs across it as a light. */
const Floor = (() => {
  const cv = document.getElementById('floor'), gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return { mood() {}, pulse() {}, set() {}, wave() {} };
  const VS = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`, FS = `#version 300 es
precision highp float;out vec4 o;uniform vec2 R;uniform float T;uniform vec3 M;uniform vec3 L[8];uniform float W;
float line(float x,float w){float d=abs(fract(x-.5)-.5),f=fwidth(x);return (1.-smoothstep(w*f,(w+1.3)*f,d))*clamp(1.-f*1.6,0.,1.);}
void main(){vec2 u=(gl_FragCoord.xy-.5*R)/R.y;vec3 c=vec3(.031,.039,.078);float h=.17;
 c+=M*.16*exp(-abs(u.y-h)*7.)+vec3(.10,.07,.22)*exp(-length(u-vec2(-.7,.5))*2.2)+M*.05*exp(-length(u-vec2(.6,-.45))*2.);
 if(u.y<h){float z=.34/(h-u.y+.004);vec2 g=vec2(u.x*z*2.4,z*2.4+T*.05);float fade=exp(-z*.16)*smoothstep(0.,.05,h-u.y);
  float a=max(line(g.x,.1),line(g.y,.1));c+=mix(M,vec3(.56,.66,1.),.35)*a*fade*mix(.13,.36,smoothstep(.6,3.,z));
  float wa=T-W;if(wa>0.&&wa<1.8){float d=length(vec2(g.x*.8,z*2.4-3.)),q=abs(d-wa*11.);c+=mix(M,vec3(1.),.25)*exp(-q*1.3)*(1.-wa/1.8)*fade*.6;}
  for(int i=0;i<8;i++){float age=T-L[i].y;if(age<0.||age>3.2)continue;float zz=mix(15.,.6,age/3.2),dx=abs(g.x-L[i].x),dz=z*2.4-zz*2.4;float tail=exp(-max(dz,0.)*.5)*step(-.12,dz);c+=mix(vec3(.75,.85,1.),M,.4)*(1.-smoothstep(.0,.055,dx))*tail*fade*1.5*L[i].z;}}
 c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)*.012;o=vec4(c,1.);}`;
  const mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(pr, 'p'), 2, gl.FLOAT, false, 0, 0);
  const u = n => gl.getUniformLocation(pr, n), uR = u('R'), uT = u('T'), uM = u('M'), uL = u('L'), uW = u('W'), COL = { idle: [.30, .42, 1], win: [.10, .92, .68], loss: [1, .30, .36], fair: [1, .72, .25], check: [1, .72, .25], empty: [.30, .42, 1] };
  let wv = -99, cur = [...COL.idle], to = COL.idle, full = true, last = 0, raf = 0, k = 0; const L = new Float32Array(24).fill(-99), t0 = performance.now(), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const moving = () => full && !calm.matches && !document.hidden && document.hasFocus();
  function size() { const s = .6 * Math.min(devicePixelRatio, 1.5); cv.width = Math.max(1, innerWidth * s | 0); cv.height = Math.max(1, innerHeight * s | 0); gl.viewport(0, 0, cv.width, cv.height); }
  function draw(now) { raf = 0; const move = moving(); if (move && now - last < 32) { raf = requestAnimationFrame(draw); return; } last = now; let settled = true; for (let i = 0; i < 3; i++) { const d = to[i] - cur[i]; if (Math.abs(d) > .004) settled = false; cur[i] += move ? d * .09 : d; }
    gl.uniform2f(uR, cv.width, cv.height); gl.uniform1f(uT, (now - t0) / 1000); gl.uniform3fv(uM, cur); gl.uniform3fv(uL, L); gl.uniform1f(uW, wv); gl.drawArrays(gl.TRIANGLES, 0, 3); if (move) raf = requestAnimationFrame(draw); }
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  addEventListener('resize', () => { size(); kick(); }); addEventListener('focus', kick); addEventListener('blur', kick); document.addEventListener('visibilitychange', kick); size(); kick();
  return { mood(m) { to = COL[m] || COL.idle; kick(); }, set(f) { full = f; kick(); }, wave() { if (moving()) { wv = (performance.now() - t0) / 1000; kick(); } }, pulse(n, strong) { if (!moving()) return; for (let i = 0; i < Math.min(n, 6); i++) { L[k * 3] = Math.floor(Math.random() * 15 - 7); L[k * 3 + 1] = (performance.now() - t0) / 1000 + i * .22; L[k * 3 + 2] = strong ? 1.6 : .8; k = (k + 1) % 8; } kick(); } };
})();
