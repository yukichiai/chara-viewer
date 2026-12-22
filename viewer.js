(function createViewer(embed) {
  'use strict';
  // The comparison page mounts one instance per canvas. The main viewer
  // keeps its own controls, catalogue and URL handling.
  if (!embed && document.currentScript?.hasAttribute('data-embed')) {
    window.createCharaViewer = createViewer;
    return;
  }
  const CHARAS = embed ? [embed.character] : [
    { id: '08', name: 'ピエロ・道化師少女', revision: 'b0052000' },
    { id: '13', name: 'サメ着ぐるみ少女' },
    { id: '12', name: 'ピンク髪・羽根ベルト少女' },
    { id: '18', name: '青白ロリィタ・眼鏡少女' },
    { id: '22', name: 'ひまわり少女' },
    { id: '27', name: 'サイバーツインテ少女' },
    { id: '26', name: '森の画家少女（ハート目）' },
    { id: '28', name: 'アヒル帽子・白髪セーラー少女' },
    { id: '29', name: 'オオカミ着ぐるみ少女' },
    { id: '30', name: 'ニワトリ帽子・白髪セーラー少女' },
    { id: '31', name: 'シャチ耳の少女（Orca）', motionRevision: 'footwork1' },
  ];

  const FV = {
    canvas: embed?.canvas || document.getElementById('finalCanvas'), gl: null, prog: null, progLine: null,
    parts: [], stamp: '', mode: 'tex', ortho: false,
    lightMode: 'default', ltYaw: 28, ltShadow: 0.38, ltBorder: 0.48, ltRim: 0.35, useTransferNormal: true,
    yaw: 0.0, pitch: 0.05, dist: 2.6, panX: 0, panY: 0, panZ: 0, drag: null, raf: false,
    morphNames: new Set(), blinkStart: 0, lastBlink: 0, mouthOn: true,
  };
  const emptyEl = embed?.status || document.getElementById('final-empty');

  function mat4Mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  function initFinal3D() {
    if (FV.gl || !FV.canvas) return;
    const gl = FV.canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: false });
    if (!gl) { emptyEl.textContent = 'このブラウザーでは 3D を表示できません'; return; }
    FV.gl = gl;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const link = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
    FV.prog = link(
      `attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aUV;
       uniform mat4 uMVP; uniform mat4 uMV; uniform mat3 uNrmMat;
       varying vec3 vN; varying vec3 vVP; varying vec4 vUV;
       void main(){
         vN = normalize(uNrmMat * aNrm);
         vVP = (uMV * vec4(aPos, 1.0)).xyz;
         vUV = aUV;
         gl_Position = uMVP * vec4(aPos, 1.0);
       }`,
      `precision mediump float;
       varying vec3 vN; varying vec3 vVP; varying vec4 vUV;
       uniform sampler2D uTex; uniform bool uUseTex; uniform bool uAlpha; uniform vec3 uColor;
       uniform sampler2D uLipMask; uniform float uClosedLip; uniform bool uLipRim;
       uniform int uLightMode; uniform bool uOrtho;
       uniform vec3 uLightDir; uniform float uLtShadow; uniform float uLtBorder; uniform float uLtRim;
       void main(){
         vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
         vec4 t = texture2D(uTex, vUV.xy);
         if (uAlpha && t.a < 0.5) discard;
         vec3 base = uUseTex ? t.rgb : uColor;
         if (uUseTex && uClosedLip >= 0.0) {
           float stroke = texture2D(uLipMask, vUV.zw).r;
           vec3 closed = mix(t.rgb, vec3(0.46, 0.34, 0.33), stroke);
           base = mix(uLipRim ? uColor : t.rgb, closed, uClosedLip);
         }
         if (uLightMode == 1) {
           vec3 L = normalize(uLightDir);
           float ndl = dot(n, L);
           float hl = ndl * 0.5 + 0.5;
           float blur1 = 0.085;
           float s1 = smoothstep(uLtBorder - blur1, uLtBorder + blur1, hl);
           float b2 = max(0.05, uLtBorder - 0.16);
           float blur2 = 0.12;
           float s2 = smoothstep(b2 - blur2, b2 + blur2, hl);
           vec3 sh1Tint = mix(vec3(1.0), vec3(0.84, 0.77, 0.88), uLtShadow);
           vec3 sh2Tint = mix(vec3(1.0), vec3(0.72, 0.65, 0.79), uLtShadow * 0.90);
           vec3 litCol = mix(base * sh2Tint, base * sh1Tint, s2);
           litCol = mix(litCol, base, s1);
           float hemi = n.y * 0.5 + 0.5;
           litCol *= mix(0.96, 1.00, hemi);
           vec3 V = uOrtho ? vec3(0.0, 0.0, 1.0) : normalize(-vVP);
           float rimRaw = pow(1.0 - max(dot(n, V), 0.0), 3.2);
           float rimStep = smoothstep(0.30, 0.72, rimRaw);
           float rimDir = mix(0.45, 1.0, smoothstep(-0.25, 0.65, ndl));
           vec3 rimTint = mix(vec3(1.0, 0.97, 0.99), base * 1.30 + vec3(0.16), 0.25);
           litCol += rimTint * (rimStep * rimDir * uLtRim * 0.42);
           gl_FragColor = vec4(clamp(litCol, vec3(0.0), vec3(1.0)), 1.0);
         } else {
           float d1 = max(dot(n, normalize(vec3(0.45, 0.72, 0.85))), 0.0);
           float d2 = max(dot(n, normalize(vec3(-0.65, 0.25, 0.45))), 0.0);
           float k = uUseTex ? min(1.0, 0.62 + 0.30 * d1 + 0.08 * d2) : min(1.0, 0.28 + 0.56 * d1 + 0.16 * d2);
           gl_FragColor = vec4(min(base * k, vec3(1.0)), 1.0);
         }
       }`,
    );
    // 面側の polygonOffset だけで重なりを解消し、奥のワイヤーは深度で隠す。
    FV.progLine = link(
      `attribute vec3 aPos; uniform mat4 uMVP;
       void main(){ gl_Position = uMVP * vec4(aPos, 1.0); }`,
      `precision mediump float; uniform vec4 uColor; void main(){ gl_FragColor = uColor; }`,
    );
    if (embed) return; // input and resizing are shared by the whole comparison
    const c = FV.canvas;
    const pts = new Map();
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { FV.drag = null; FV.pinch = pinchLen(); return; }
      const mode = (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
      FV.drag = { mode, x: e.clientX, y: e.clientY };
    });
    const pinchLen = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    c.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && FV.pinch) {
        const len = pinchLen();
        FV.dist = Math.max(0.35, Math.min(8, FV.dist * (FV.pinch / len)));
        FV.pinch = len;
        requestFinalRender();
        return;
      }
      if (!FV.drag) return;
      const dx = e.clientX - FV.drag.x, dy = e.clientY - FV.drag.y;
      FV.drag.x = e.clientX; FV.drag.y = e.clientY;
      if (FV.drag.mode === 'orbit') {
        FV.yaw -= dx * 0.0085;
        FV.pitch = Math.max(-1.45, Math.min(1.45, FV.pitch + dy * 0.0085));
      } else {
        const s = FV.dist * 0.0014;
        FV.panX -= dx * s; FV.panY += dy * s;
      }
      requestFinalRender();
    });
    const end = (e) => { pts.delete(e.pointerId); FV.drag = null; FV.pinch = 0; };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      FV.dist = Math.max(0.35, Math.min(8, FV.dist * Math.exp(e.deltaY * 0.0011)));
      requestFinalRender();
    }, { passive: false });
    c.addEventListener('dblclick', () => resetFinalCamera());
    if (window.ResizeObserver) new ResizeObserver(() => resizeFinal3D()).observe(c.parentElement);
    window.addEventListener('resize', resizeFinal3D);
  }
  function resetFinalCamera() {
    FV.yaw = 0; FV.pitch = 0.05; FV.dist = 2.6; FV.panX = 0; FV.panY = 0; FV.panZ = 0;
    // 頭の先から足もとまでが画面に収まるようにする
    if (FV.parts.length) {
      const y0 = Math.min(...FV.parts.map((m) => m.bb[1])), y1 = Math.max(...FV.parts.map((m) => m.bb[4]));
      if (Number.isFinite(y0) && Number.isFinite(y1)) {
        FV.panY = 0.5 * (y0 + y1);
        // 手前に出ている所（おなか・つま先など）は大きく写るので、その分だけ離れる
        const front = Math.max(0, ...FV.parts.map((m) => m.bb[5]));
        FV.dist = Math.max(2.6, front + ((y1 - y0) * 0.56) / Math.tan(19 * Math.PI / 180));
      }
    }
    requestFinalRender();
  }
  function resizeFinal3D() {
    const c = FV.canvas;
    if (!c) return;
    const r = c.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    requestFinalRender();
  }
  function requestFinalRender() {
    if (FV.raf) return;
    FV.raf = true;
    requestAnimationFrame(() => { FV.raf = false; drawFinal3D(); });
  }
  const FV_ORTHO_CAM = 20;
  function fvMatrices() {
    const aspect = FV.canvas.width / Math.max(FV.canvas.height, 1);
    const fov = 38 * Math.PI / 180, f = 1 / Math.tan(fov / 2), near = FV.ortho ? 0.05 : 0.01, far = FV.ortho ? 2 * FV_ORTHO_CAM : 40;
    const halfH = Math.max(0.05, FV.dist * Math.tan(fov / 2));
    const camZ = FV.ortho ? FV_ORTHO_CAM : FV.dist;
    const proj = FV.ortho
      ? new Float32Array([1 / (aspect * halfH), 0, 0, 0, 0, 1 / halfH, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1])
      : new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
    const yaw = FV.yaw, pitch = FV.pitch;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const rot = mat4Mul(new Float32Array([1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, 0, 1]),
      new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]));
    const pivot = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -FV.panY, -(FV.panZ || 0), 1]);
    const trans = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -FV.panX, 0, -camZ, 1]);
    const mv = mat4Mul(trans, mat4Mul(rot, pivot));
    return { mv, mvp: mat4Mul(proj, mv), rot };
  }

  // ---- 床（網目・映り込み・足もとの影） ----
  const FLOOR_VS = `#version 300 es
in vec3 aPos; uniform mat4 uMVP; out vec3 vP;
void main(){ vP = aPos; gl_Position = uMVP * vec4(aPos, 1.0); }`;
  const FLOOR_FS = `#version 300 es
precision highp float;
in vec3 vP; out vec4 oC;
uniform sampler2D uCol, uDep; uniform vec2 uPx, uSize; uniform mat4 uInv; uniform float uF, uUp, uS, uFade, uBlur, uGrid; uniform vec3 uTint, uGridC;
void main(){
  float r = length(vP.xz), edge = 1.0 - smoothstep(5.2, 6.8, r);
  vec2 uv = gl_FragCoord.xy / uSize;
  float d = texture(uDep, uv).r;
  vec4 w = uInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  float h = max(0.0, w.y / w.w - uF);
  float blur = 0.45 + clamp(h, 0.0, 1.2) * uBlur;
  vec4 c = vec4(0.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture(uCol, uv + vec2(i, j) * uPx * blur);
  c /= 9.0;
  float k = uS * exp(-h * uFade) * (1.0 - smoothstep(0.9, 1.9, h));
  vec2 a = vP.xz * vec2(1.0, 1.35), b = (vP.xz - vec2(-0.34, -0.06)) * vec2(0.9, 2.6);
  float sh = exp(-dot(a, a) / 0.035) * 0.20 + exp(-dot(b, b) / 0.16) * 0.10;
  vec4 base = vec4(uTint, 1.0) * 0.26 * edge;
  base = vec4(uTint * 0.25, 1.0) * sh + base * (1.0 - sh);
  vec4 ref = c * k * edge;
  vec4 o = (ref + base * (1.0 - ref.a)) * uUp;
  vec2 gq = vP.xz / 0.25, gd = abs(fract(gq - 0.5) - 0.5) / max(fwidth(gq), vec2(1e-4));
  float g = (1.0 - min(min(gd.x, gd.y), 1.0)) * uGrid * (1.0 - smoothstep(2.8, 6.0, r));
  o = vec4(uGridC * g, g) + o * (1.0 - g);
  oC = o;
}`;
  function inv4(m){ const a=m,o=new Float32Array(16),b=[];
    b[0]=a[0]*a[5]-a[1]*a[4];b[1]=a[0]*a[6]-a[2]*a[4];b[2]=a[0]*a[7]-a[3]*a[4];b[3]=a[1]*a[6]-a[2]*a[5];b[4]=a[1]*a[7]-a[3]*a[5];b[5]=a[2]*a[7]-a[3]*a[6];
    b[6]=a[8]*a[13]-a[9]*a[12];b[7]=a[8]*a[14]-a[10]*a[12];b[8]=a[8]*a[15]-a[11]*a[12];b[9]=a[9]*a[14]-a[10]*a[13];b[10]=a[9]*a[15]-a[11]*a[13];b[11]=a[10]*a[15]-a[11]*a[14];
    const d=1/(b[0]*b[11]-b[1]*b[10]+b[2]*b[9]+b[3]*b[8]-b[4]*b[7]+b[5]*b[6]);
    o[0]=(a[5]*b[11]-a[6]*b[10]+a[7]*b[9])*d;o[1]=(a[2]*b[10]-a[1]*b[11]-a[3]*b[9])*d;o[2]=(a[13]*b[5]-a[14]*b[4]+a[15]*b[3])*d;o[3]=(a[10]*b[4]-a[9]*b[5]-a[11]*b[3])*d;
    o[4]=(a[6]*b[8]-a[4]*b[11]-a[7]*b[7])*d;o[5]=(a[0]*b[11]-a[2]*b[8]+a[3]*b[7])*d;o[6]=(a[14]*b[2]-a[12]*b[5]-a[15]*b[1])*d;o[7]=(a[8]*b[5]-a[10]*b[2]+a[11]*b[1])*d;
    o[8]=(a[4]*b[10]-a[5]*b[8]+a[7]*b[6])*d;o[9]=(a[1]*b[8]-a[0]*b[10]-a[3]*b[6])*d;o[10]=(a[12]*b[4]-a[13]*b[2]+a[15]*b[0])*d;o[11]=(a[9]*b[2]-a[8]*b[4]-a[11]*b[0])*d;
    o[12]=(a[5]*b[7]-a[4]*b[9]-a[6]*b[6])*d;o[13]=(a[0]*b[9]-a[1]*b[7]+a[2]*b[6])*d;o[14]=(a[13]*b[1]-a[12]*b[3]-a[14]*b[0])*d;o[15]=(a[8]*b[3]-a[9]*b[1]+a[10]*b[0])*d;return o; }
  function drawStage3D(gl, canvas, mvp, y0, y1, body) {
    if (!Number.isFinite(y0) || !Number.isFinite(y1)) return;
    const css = getComputedStyle(document.documentElement);
    const rgb = (n, d) => { const v = css.getPropertyValue(n).trim() || d; return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255); };
    let S = gl.__stage3d;
    if (!S) {
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
      const pr = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); return p; };
      S = gl.__stage3d = { p: pr(FLOOR_VS, FLOOR_FS), buf: gl.createBuffer(), fb: gl.createFramebuffer(), col: gl.createTexture(), dep: gl.createTexture(), w: 0, h: 0 };
    }
    const f = y0 - 0.002, W = canvas.width, H = canvas.height, w = W >> 1, h = H >> 1;
    gl.activeTexture(gl.TEXTURE0);
    if (S.w !== w || S.h !== h) {
      S.w = w; S.h = h;
      const tex = (t, i, fm, ty) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, fm, ty, null); const n = fm === gl.RGBA ? gl.LINEAR : gl.NEAREST;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, n); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, n); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); };
      tex(S.col, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE); tex(S.dep, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, S.col, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, S.dep, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const inv = inv4(mvp);
    const eye = (z) => { const q = [0, 1, 2, 3].map((i) => inv[8 + i] * z + inv[12 + i]); return q.map((e) => e / q[3]); };
    const en = eye(-1), ef = eye(1), st = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
    const persp = Math.abs(inv[11]) > 1e-5 * Math.abs(inv[15]);
    const up = persp ? st(0.02, 0.3, inv[9] / inv[11] - f) : st(0.01, 0.12, (en[1] - ef[1]) / Math.hypot(en[0] - ef[0], en[1] - ef[1], en[2] - ef[2]));
    const above = up > 0.001;
    const rm = new Float32Array(mvp);
    for (let i = 0; i < 4; i++) { rm[4 + i] = -mvp[4 + i]; rm[12 + i] = mvp[12 + i] + 2 * f * mvp[4 + i]; }
    {
      const ri = inv4(rm), pl = [0, 1, 0, -f], c = [0, 1, 2, 3].map((k) => pl[0] * ri[k * 4] + pl[1] * ri[k * 4 + 1] + pl[2] * ri[k * 4 + 2] + pl[3] * ri[k * 4 + 3]);
      const k = 2 / (Math.sign(c[0]) * c[0] + Math.sign(c[1]) * c[1] + c[2] + c[3]);
      if (above && Number.isFinite(k) && k > 0) for (let i = 0; i < 4; i++) rm[i * 4 + 2] = pl[i] * k - rm[i * 4 + 3];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (body && above) body(rm);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
    {
      gl.useProgram(S.p);
      const u = (n) => gl.getUniformLocation(S.p, n), s = 7.2;
      gl.bindBuffer(gl.ARRAY_BUFFER, S.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-s, f, -s, s, f, -s, s, f, s, -s, f, -s, s, f, s, -s, f, s]), gl.DYNAMIC_DRAW);
      const a = gl.getAttribLocation(S.p, 'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.col); gl.uniform1i(u('uCol'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, S.dep); gl.uniform1i(u('uDep'), 1);
      gl.uniform2f(u('uPx'), 1 / w, 1 / h); gl.uniform2f(u('uSize'), W, H); gl.uniformMatrix4fv(u('uInv'), false, inv4(rm)); gl.uniformMatrix4fv(u('uMVP'), false, mvp);
      gl.uniform1f(u('uF'), f); gl.uniform1f(u('uUp'), up); gl.uniform1f(u('uFade'), parseFloat(css.getPropertyValue('--floor-fade')) || 1.2); gl.uniform1f(u('uBlur'), parseFloat(css.getPropertyValue('--floor-blur')) || 2); gl.uniform1f(u('uS'), parseFloat(css.getPropertyValue('--floor-ref')) || 0.45); gl.uniform3fv(u('uTint'), rgb('--floor-tint', '#d8c9b4')); gl.uniform3fv(u('uGridC'), rgb('--floor-grid', '#8d99aa')); gl.uniform1f(u('uGrid'), parseFloat(css.getPropertyValue('--floor-grid-a')) || 0.3);
      gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disableVertexAttribArray(a);
      gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  }

  function drawFinal3D() {
    const gl = FV.gl;
    if (!gl || !FV.canvas.width) return;
    gl.viewport(0, 0, FV.canvas.width, FV.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    if (!FV.parts.length) return;
    const { mv, mvp, rot } = fvMatrices();
    if (embed) embed.positionLabel(mvp, FV.motion?.active >= 0 ? FV.motion : null);
    const nrm = new Float32Array([rot[0], rot[1], rot[2], rot[4], rot[5], rot[6], rot[8], rot[9], rot[10]]);
    const P = FV.prog;
    gl.useProgram(P);
    gl.uniformMatrix4fv(gl.getUniformLocation(P, 'uMVP'), false, mvp);
    gl.uniformMatrix4fv(gl.getUniformLocation(P, 'uMV'), false, mv);
    gl.uniformMatrix3fv(gl.getUniformLocation(P, 'uNrmMat'), false, nrm);
    gl.uniform1i(gl.getUniformLocation(P, 'uLightMode'), FV.lightMode === 'liltoon' ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(P, 'uOrtho'), FV.ortho ? 1 : 0);
    const ltAz = (FV.ltYaw * Math.PI) / 180;
    const ltEl = (26 * Math.PI) / 180;
    const wlx = Math.sin(ltAz) * Math.cos(ltEl);
    const wly = Math.sin(ltEl);
    const wlz = Math.cos(ltAz) * Math.cos(ltEl);
    const vlx = nrm[0] * wlx + nrm[3] * wly + nrm[6] * wlz;
    const vly = nrm[1] * wlx + nrm[4] * wly + nrm[7] * wlz;
    const vlz = nrm[2] * wlx + nrm[5] * wly + nrm[8] * wlz;
    gl.uniform3f(gl.getUniformLocation(P, 'uLightDir'), vlx, vly, vlz);
    gl.uniform1f(gl.getUniformLocation(P, 'uLtShadow'), FV.ltShadow);
    gl.uniform1f(gl.getUniformLocation(P, 'uLtBorder'), FV.ltBorder);
    gl.uniform1f(gl.getUniformLocation(P, 'uLtRim'), FV.ltRim);
    const aPos = gl.getAttribLocation(P, 'aPos'), aNrm = gl.getAttribLocation(P, 'aNrm'), aUV = gl.getAttribLocation(P, 'aUV');
    const lqBody = () => {
      for (const m of FV.parts) {
        const useTex = FV.mode === 'tex' && !!m.tex;
        gl.bindBuffer(gl.ARRAY_BUFFER, m.posBuf); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, (!FV.useTransferNormal && m.rawNrmBuf) ? m.rawNrmBuf : m.nrmBuf); gl.enableVertexAttribArray(aNrm); gl.vertexAttribPointer(aNrm, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.uvBuf); gl.enableVertexAttribArray(aUV); gl.vertexAttribPointer(aUV, m.lipMask ? 4 : 2, gl.FLOAT, false, 0, 0);
        gl.uniform1f(gl.getUniformLocation(P, 'uClosedLip'), m.lipMask ? (m.lipWeight ?? 1) : -1);
        if (m.lipMask) {
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, m.lipMask);
          gl.uniform1i(gl.getUniformLocation(P, 'uLipMask'), 2);
          gl.uniform1i(gl.getUniformLocation(P, 'uLipRim'), m.lipRim ? 1 : 0);
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, m.tex || FV.whiteTex);
        gl.uniform1i(gl.getUniformLocation(P, 'uTex'), 0);
        gl.uniform1i(gl.getUniformLocation(P, 'uUseTex'), useTex ? 1 : 0);
        gl.uniform1i(gl.getUniformLocation(P, 'uAlpha'), (useTex && m.alpha && m.tex) ? 1 : 0);
        gl.uniform1i(gl.getUniformLocation(P, 'uLightMode'), (useTex && FV.lightMode === 'liltoon') ? 1 : 0);
        const col = FV.mode === 'tex' ? m.color : [0.74, 0.74, 0.76];
        gl.uniform3fv(gl.getUniformLocation(P, 'uColor'), col);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idxBuf);
        gl.drawElements(gl.TRIANGLES, m.idxCount, gl.UNSIGNED_INT, 0);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
    };
    drawStage3D(gl, FV.canvas, mvp, Math.min(...FV.parts.map((m) => m.bb[1])), Math.max(...FV.parts.map((m) => m.bb[4])), (rm) => { gl.useProgram(P); gl.uniformMatrix4fv(gl.getUniformLocation(P, 'uMVP'), false, rm); lqBody(); });
    gl.useProgram(P); gl.uniformMatrix4fv(gl.getUniformLocation(P, 'uMVP'), false, mvp);
    lqBody();
    gl.disableVertexAttribArray(aUV);
    gl.disableVertexAttribArray(aNrm);
    if (FV.mode === 'both') {
      const L = FV.progLine;
      gl.useProgram(L);
      gl.uniformMatrix4fv(gl.getUniformLocation(L, 'uMVP'), false, mvp);
      gl.uniform4fv(gl.getUniformLocation(L, 'uColor'), [0.16, 0.16, 0.16, 0.55]);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const lp = gl.getAttribLocation(L, 'aPos');
      for (const m of FV.parts) {
        gl.bindBuffer(gl.ARRAY_BUFFER, m.posBuf); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.edgeBuf);
        gl.drawElements(gl.LINES, m.edgeCount, gl.UNSIGNED_INT, 0);
      }
      gl.disable(gl.BLEND);
    }
  }

  // 3×4 のスキニング行列を 1/16384 単位の符号付き整数で格納。
  async function loadMotion(character, spec) {
    if (!spec) return null;
    const { count, head, hairStart } = spec;
    const tracks = await Promise.all(spec.tracks.map(async track => {
      const response = await fetch(assetUrl(character, track.file, character.motionRevision));
      if (!response.ok) throw new Error('Motion HTTP ' + response.status);
      const bytes = new DataView(await response.arrayBuffer());
      const size = track.frames * count * 12;
      if (bytes.byteLength !== size * 2) throw new Error('Invalid motion length');
      const mats = new Float32Array(size);
      for (let i = 0; i < size; i++) mats[i] = bytes.getInt16(i * 2, true) / 16384;
      return { ...track, mats };
    }));
    return { tracks, head, hairStart, cur: new Float32Array(count * 12), active: 0, hair: true };
  }

  function assetUrl(character, file, revision = character.revision) {
    const query = revision ? '?v=' + revision : '';
    return `data/${character.id}/${file}${query}`;
  }
  async function loadModel(id) {
    const gl = FV.gl;
    const character = CHARAS.find(c => c.id === id);
    const res = await fetch(assetUrl(character, 'model.json'));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (FV.want !== id) return;
    const motion = await loadMotion(character, data.motion);
    if (FV.want !== id) return;
    if (!FV.whiteTex) {
      FV.whiteTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, FV.whiteTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    }
    const mk = (target, arr) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, arr, gl.STATIC_DRAW); return b; };
    const texCache = {};
    const loadTex = (rel) => texCache[rel] || (texCache[rel] = new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        resolve(t);
      };
      im.onerror = () => resolve(null);
      im.src = assetUrl(character, rel);
    }));
    if (embed) {
      const textures = (data.parts || []).map(p => p.texture).filter(Boolean);
      if ((await Promise.all(textures.map(loadTex))).some(t => !t)) throw new Error('Texture unavailable');
    }
    const computeGeoNormals = (pos, idx) => {
      const n = pos.length;
      const g = new Float32Array(n);
      for (let k = 0; k < idx.length; k += 3) {
        const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        g[a] += nx; g[a + 1] += ny; g[a + 2] += nz;
        g[b] += nx; g[b + 1] += ny; g[b + 2] += nz;
        g[c] += nx; g[c + 1] += ny; g[c + 2] += nz;
      }
      const acc = new Map();
      const keys = new Array(n / 3);
      for (let i = 0; i < n; i += 3) {
        const k = `${Math.round(pos[i] * 1e4)},${Math.round(pos[i + 1] * 1e4)},${Math.round(pos[i + 2] * 1e4)}`;
        keys[i / 3] = k;
        let v = acc.get(k);
        if (!v) { v = [0, 0, 0]; acc.set(k, v); }
        v[0] += g[i]; v[1] += g[i + 1]; v[2] += g[i + 2];
      }
      for (let i = 0; i < n; i += 3) {
        const v = acc.get(keys[i / 3]);
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        g[i] = v[0] / l; g[i + 1] = v[1] / l; g[i + 2] = v[2] / l;
      }
      return g;
    };
    const fl = data.anims?.flap;
    const flap = fl && fl.frames > 1 && fl.bones?.length && fl.mats?.length === fl.frames * fl.bones.length * 12
      ? { fps: fl.fps || 24, frames: fl.frames, boneCount: fl.bone_count, bones: fl.bones, mats: new Float32Array(fl.mats), cur: null }
      : null;
    if (flap) { // cur：いまのコマの、骨ごとの 3×4 行列（動かない骨はそのまま）
      flap.cur = new Float32Array(flap.boneCount * 12);
      for (let b = 0; b < flap.boneCount; b++) { flap.cur[b * 12] = 1; flap.cur[b * 12 + 5] = 1; flap.cur[b * 12 + 10] = 1; }
    }
    const parts = [];
    for (const p of data.parts || []) {
      if (!p.indices?.length) continue;
      const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.positions.length; i += 3) {
        for (let a = 0; a < 3; a++) { const v = p.positions[i + a]; if (v < bb[a]) bb[a] = v; if (v > bb[a + 3]) bb[a + 3] = v; }
      }
      const rawNrmArr = (p.raw_normals && p.raw_normals.length === p.normals.length)
        ? new Float32Array(p.raw_normals)
        : (p.face ? computeGeoNormals(p.positions, p.indices) : null);
      const hasMorph = p.morphs && Object.keys(p.morphs).length;
      const animated = !!(flap || motion);
      const rigidBone = animated && Number.isInteger(p.rigid_bone) ? p.rigid_bone : null;
      const skinned = animated && (rigidBone !== null || (p.skin_i?.length === (p.positions.length / 3) * 4 && p.skin_w?.length === p.skin_i.length));
      const basePosArr = (hasMorph || skinned) ? new Float32Array(p.positions) : null;
      const lip = p.closed_lip;
      const lipMaskFile = lip?.mask ? lip.mask.replace(/^final_v6_/, '') : null;
      const lipMask = (lip && lipMaskFile && lip.uv?.length === p.uvs.length) ? await loadTex(lipMaskFile) : null;
      let uvArr = new Float32Array(p.uvs);
      if (lipMask) {
        uvArr = new Float32Array(p.uvs.length * 2);
        for (let i = 0; i < p.uvs.length; i += 2) {
          uvArr[2 * i] = p.uvs[i]; uvArr[2 * i + 1] = p.uvs[i + 1];
          uvArr[2 * i + 2] = lip.uv[i]; uvArr[2 * i + 3] = lip.uv[i + 1];
        }
      }
      parts.push({
        bb,
        skinned, rigidBone,
        skinI: skinned && rigidBone === null ? new Uint16Array(p.skin_i) : null,
        skinW: skinned && rigidBone === null ? new Uint8Array(p.skin_w) : null,
        baseNrm: skinned ? new Float32Array(p.normals) : null,
        workNrm: skinned ? new Float32Array(p.normals.length) : null,
        baseRawNrm: skinned && rawNrmArr ? rawNrmArr : null,
        workRawNrm: skinned && rawNrmArr ? new Float32Array(rawNrmArr.length) : null,
        basePos: basePosArr,
        workPos: basePosArr ? new Float32Array(basePosArr.length) : null,
        morphs: Object.fromEntries(Object.entries(p.morphs || {}).map(([k, v]) => [k, { i: new Uint32Array(v.i), d: new Float32Array(v.d) }])),
        posBuf: mk(gl.ARRAY_BUFFER, new Float32Array(p.positions)),
        nrmBuf: mk(gl.ARRAY_BUFFER, new Float32Array(p.normals)),
        rawNrmBuf: rawNrmArr ? mk(gl.ARRAY_BUFFER, rawNrmArr) : null,
        uvBuf: mk(gl.ARRAY_BUFFER, uvArr),
        lipMask, lipRim: !!(lip && lip.rim), lipWeight: 1,
        idxBuf: mk(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(p.indices)),
        edgeBuf: mk(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(p.edges)),
        idxCount: p.indices.length, edgeCount: p.edges.length,
        tex: p.texture ? await loadTex(p.texture) : null,
        alpha: !!p.alpha, color: p.color || [0.8, 0.8, 0.8],
      });
    }
    if (FV.want !== id) {
      for (const m of parts) for (const b of [m.posBuf, m.nrmBuf, m.rawNrmBuf, m.uvBuf, m.idxBuf, m.edgeBuf]) if (b) gl.deleteBuffer(b);
      return;
    }
    const oldTex = new Set();
    for (const m of FV.parts) {
      for (const b of [m.posBuf, m.nrmBuf, m.rawNrmBuf, m.uvBuf, m.idxBuf, m.edgeBuf]) if (b) gl.deleteBuffer(b);
      if (m.tex) oldTex.add(m.tex);
      if (m.lipMask) oldTex.add(m.lipMask);
    }
    oldTex.forEach((t) => gl.deleteTexture(t));
    FV.parts = parts;
    FV.stamp = id;
    FV.morphNames = new Set(data.morph_names || []);
    FV.blinkStart = performance.now();
    FV.mouthStart = FV.blinkStart;
    FV.lastBlink = 0;
    FV.flap = flap;
    FV.flapOn = false;
    FV.motion = motion;
    if (motion) motion.start = FV.blinkStart;
    if (embed) return;
    syncMotion();
    syncMouthBtn();
    syncFlapBtn();
    // 読みこんだモデルの三角ポリゴン数（描いている三角形を数える）
    const tris = parts.reduce((n, m) => n + Math.floor((m.idxCount || 0) / 3), 0);
    const pc = document.getElementById('poly-count');
    if (pc) { pc.textContent = tris.toLocaleString('en-US') + ' 三角ポリゴン'; pc.hidden = !tris; }
  }

  // ---- 瞬き（Blink のシェイプキーをくり返し動かす） ----
  const hold = (t, a, up, keep, down) => {
    if (t < a) return 0;
    if (t < a + up) return Math.sin((Math.PI / 2) * ((t - a) / up));
    if (t < a + up + keep) return 1;
    if (t < a + up + keep + down) return Math.cos((Math.PI / 2) * ((t - a - up - keep) / down));
    return 0;
  };
  const BLINK_DUR = 1.45;
  // 骨の行列（3×4、骨ごとに 12 個）で頂点と法線を動かす
  function skinInto(M, m, srcPos, srcNrm, outPos, outNrm) {
    const nv = srcPos.length / 3;
    const acc = new Float32Array(12);
    for (let i = 0; i < nv; i++) {
      const o = i * 3;
      let q = acc;
      if (m.rigidBone !== null) {
        q = M.subarray(m.rigidBone * 12, m.rigidBone * 12 + 12);
      } else {
        acc.fill(0);
        for (let k = 0; k < 4; k++) {
          const w = m.skinW[i * 4 + k] / 255;
          if (w <= 0) continue;
          const b = m.skinI[i * 4 + k] * 12;
          for (let j = 0; j < 12; j++) acc[j] += M[b + j] * w;
        }
      }
      if (outPos) {
        const x = srcPos[o], y = srcPos[o + 1], z = srcPos[o + 2];
        outPos[o] = q[0] * x + q[1] * y + q[2] * z + q[3];
        outPos[o + 1] = q[4] * x + q[5] * y + q[6] * z + q[7];
        outPos[o + 2] = q[8] * x + q[9] * y + q[10] * z + q[11];
      }
      if (srcNrm && outNrm) {
        const x = srcNrm[o], y = srcNrm[o + 1], z = srcNrm[o + 2];
        const rx = q[0] * x + q[1] * y + q[2] * z, ry = q[4] * x + q[5] * y + q[6] * z, rz = q[8] * x + q[9] * y + q[10] * z;
        const l = Math.hypot(rx, ry, rz) || 1;
        outNrm[o] = rx / l; outNrm[o + 1] = ry / l; outNrm[o + 2] = rz / l;
      }
    }
  }
  function applyFVDeform(weights, skinMats) {
    const gl = FV.gl;
    if (!gl) return;
    for (const m of FV.parts) {
      if (m.lipMask) {
        const open = (weights.A || 0) + (weights.I || 0) + (weights.U || 0) + (weights.E || 0) + (weights.O || 0);
        m.lipWeight = Math.max(0, 1 - 5 * open);
      }
      if (!m.basePos || !m.workPos) continue;
      let morphActive = false;
      for (const k of Object.keys(m.morphs)) if ((weights[k] || 0) > 1e-4) { morphActive = true; break; }
      const skinNow = !!skinMats && m.skinned;
      if (!morphActive && !m.morphDirty && !skinNow && !m.skinDirty) continue;
      const arr = m.workPos;
      arr.set(m.basePos);
      if (morphActive) {
        for (const [k, mv] of Object.entries(m.morphs)) {
          const w = weights[k] || 0;
          if (w <= 1e-4) continue;
          for (let n = 0; n < mv.i.length; n++) {
            const o = mv.i[n] * 3, q = n * 3;
            arr[o] += mv.d[q] * w; arr[o + 1] += mv.d[q + 1] * w; arr[o + 2] += mv.d[q + 2] * w;
          }
        }
      }
      if (skinNow) {
        skinInto(skinMats, m, arr, m.baseNrm, arr, m.workNrm);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.nrmBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.workNrm);
        if (m.workRawNrm && m.rawNrmBuf) {
          skinInto(skinMats, m, m.baseRawNrm, m.baseRawNrm, null, m.workRawNrm);
          gl.bindBuffer(gl.ARRAY_BUFFER, m.rawNrmBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.workRawNrm);
        }
      } else if (m.skinDirty) { // 羽ばたきを切ったら、法線を T ポーズのものに戻す
        gl.bindBuffer(gl.ARRAY_BUFFER, m.nrmBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.baseNrm);
        if (m.baseRawNrm && m.rawNrmBuf) { gl.bindBuffer(gl.ARRAY_BUFFER, m.rawNrmBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.baseRawNrm); }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, m.posBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr);
      m.morphDirty = morphActive;
      m.skinDirty = skinNow;
    }
    requestFinalRender();
  }
  // ---- 羽ばたき（データを持つキャラだけ。コマの間はなめらかにつなぎ、最後のコマから最初へ戻る） ----
  function flapMats(now) {
    const f = FV.flap;
    const pos = FV.flapHold ?? ((((now - FV.flapStart) / 1000) * f.fps) % f.frames); // flapHold は確認用
    const a = Math.floor(pos) % f.frames, b = (a + 1) % f.frames, t = pos - Math.floor(pos);
    const nb = f.bones.length;
    for (let k = 0; k < nb; k++) {
      const o = f.bones[k] * 12, pa = (a * nb + k) * 12, pb = (b * nb + k) * 12;
      for (let j = 0; j < 12; j++) f.cur[o + j] = f.mats[pa + j] * (1 - t) + f.mats[pb + j] * t;
    }
    FV.flapPos = pos;
    return f.cur;
  }
  const hairButton = document.querySelector('[data-final-anim="hair"]');
  const motionButtons = document.querySelectorAll('[data-motion]');
  function syncMotion() {
    const m = FV.motion;
    document.getElementById('motion-tools').hidden = !m;
    document.querySelector('[data-final-anim="flap"]').hidden = !!m;
    hairButton.hidden = !m;
    hairButton.disabled = !m || m.active < 0;
    hairButton.classList.toggle('active-pill', !!m?.hair);
    hairButton.setAttribute('aria-pressed', String(!!m?.hair));
    for (const b of motionButtons) {
      const on = m?.active === Number(b.dataset.motion);
      b.classList.toggle('active-pill', on);
      b.setAttribute('aria-pressed', String(on));
    }
    FV.lastBlink = null;
  }
  for (const b of motionButtons) b.addEventListener('click', () => {
    const m = FV.motion, next = Number(b.dataset.motion);
    if (!m?.tracks[next]) return;
    m.active = m.active === next ? -1 : next;
    m.start = performance.now();
    syncMotion();
  });
  hairButton?.addEventListener('click', () => {
    if (!FV.motion) return;
    FV.motion.hair = !FV.motion.hair;
    syncMotion();
  });
  function motionMats(m, now) {
    const track = m.tracks[m.active];
    const pos = Math.max(0, now - m.start) * track.fps / 1000 % track.frames;
    const a = Math.floor(pos), b = (a + 1) % track.frames, t = pos - a;
    const stride = m.cur.length;
    for (let i = 0; i < stride; i++) {
      m.cur[i] = track.mats[a * stride + i] * (1 - t) + track.mats[b * stride + i] * t;
    }
    // 揺れを切ったときも、髪は頭の動きについていく。
    if (!m.hair) {
      for (let i = m.hairStart * 12; i < stride; i += 12) {
        m.cur.copyWithin(i, m.head * 12, m.head * 12 + 12);
      }
    }
    return m.cur;
  }
  // ---- 口パク（A・I・U・E・O を順にくり返す。右上のアイコンで入／切） ----
  const bump = (t, a, len) => { const x = (t - a) / len; return x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x); };
  const MOUTH_KEYS = ['A', 'I', 'U', 'E', 'O'];
  const MOUTH_DUR = 1.95;
  const hasMouth = () => MOUTH_KEYS.every((k) => FV.morphNames.has(k));
  function blinkStep(now) {
    if (FV.parts.length) {
      const weights = {};
      let sig = '';
      if (FV.morphNames.has('Blink')) {
        const t = ((now - FV.blinkStart) / 1000) % BLINK_DUR;
        weights.Blink = FV.blinkHold ?? hold(t, 0.08, 0.14, 0.12, 0.16); // blinkHold は確認用（ふだんは使わない）
        FV.blinkNow = weights.Blink;
        sig += weights.Blink;
      }
      if (FV.mouthOn && hasMouth()) {
        const t = ((now - FV.mouthStart) / 1000) % MOUTH_DUR;
        MOUTH_KEYS.forEach((k, n) => { weights[k] = FV.mouthHold ? (FV.mouthHold[k] || 0) : bump(t, 0.05 + n * 0.35, 0.44); sig += ',' + weights[k]; }); // mouthHold は確認用
      }
      let skinMats = null;
      if (FV.flapOn && FV.flap) { skinMats = flapMats(now); sig += ';' + FV.flapPos; }
      if (FV.motion?.active >= 0) {
        skinMats = motionMats(FV.motion, now);
        sig += ';motion' + now;
      }
      if (sig !== FV.lastBlink) { FV.lastBlink = sig; applyFVDeform(weights, skinMats); }
    }
    requestAnimationFrame(blinkStep);
  }
  function syncMouthBtn() {
    const b = document.querySelector('[data-final-expr="mouth"]');
    if (!b) return;
    b.disabled = !hasMouth();
    b.classList.toggle('active-pill', !!FV.mouthOn && !b.disabled);
  }
  function syncFlapBtn() {
    const b = document.querySelector('[data-final-anim="flap"]');
    if (!b) return;
    b.disabled = !FV.flap;
    b.classList.toggle('active-pill', !!FV.flapOn && !b.disabled);
  }
  document.querySelector('[data-final-anim="flap"]')?.addEventListener('click', () => {
    if (!FV.flap) return;
    FV.flapOn = !FV.flapOn;
    FV.flapStart = performance.now();
    syncFlapBtn();
  });
  document.querySelector('[data-final-expr="mouth"]')?.addEventListener('click', () => {
    if (!hasMouth()) return;
    FV.mouthOn = !FV.mouthOn;
    FV.mouthStart = performance.now();
    syncMouthBtn();
  });

  if (embed) {
    initFinal3D();
    if (!FV.gl) throw new Error('WebGL 2 unavailable');
    FV.want = embed.character.id;
    FV.lightMode = 'default';
    FV.useTransferNormal = false;
    FV.mouthOn = false;
    FV.ortho = true;
    return {
      ready: loadModel(FV.want),
      resize: resizeFinal3D,
      render(camera, pose, time, { wire, normals, toon }) {
        Object.assign(FV, camera);
        FV.mode = wire ? 'both' : 'tex';
        FV.useTransferNormal = normals;
        FV.lightMode = toon ? 'liltoon' : 'default';
        if (FV.motion) {
          FV.motion.active = FV.motion.tracks[pose] ? pose : -1;
          FV.motion.start = 0;
        }
        const skin = FV.motion?.active >= 0 ? motionMats(FV.motion, time) : null;
        const blink = hold((time / 1000) % 4.3, 2.6, 0.09, 0.04, 0.13);
        applyFVDeform({ Blink: blink }, skin);
        requestFinalRender();
      },
    };
  }

  // ---- 表示の切りかえ ----
  document.querySelectorAll('[data-final-mode]').forEach((b) => b.addEventListener('click', () => {
    FV.mode = b.dataset.finalMode;
    document.querySelectorAll('[data-final-mode]').forEach((x) => x.classList.toggle('active-pill', x === b));
    requestFinalRender();
  }));
  document.querySelectorAll('[data-final-proj]').forEach((b) => b.addEventListener('click', () => {
    FV.ortho = b.dataset.finalProj === 'ortho';
    document.querySelectorAll('[data-final-proj]').forEach((x) => x.classList.toggle('active-pill', x === b));
    requestFinalRender();
  }));
  document.querySelectorAll('[data-final-light]').forEach((b) => b.addEventListener('click', () => {
    FV.lightMode = b.dataset.finalLight === 'liltoon' ? 'liltoon' : 'default';
    document.querySelectorAll('[data-final-light]').forEach((x) => x.classList.toggle('active-pill', x.dataset.finalLight === FV.lightMode));
    requestFinalRender();
  }));
  document.querySelectorAll('[data-final-nrm]').forEach((b) => b.addEventListener('click', () => {
    FV.useTransferNormal = b.dataset.finalNrm === 'on';
    document.querySelectorAll('[data-final-nrm]').forEach((x) => x.classList.toggle('active-pill', (x.dataset.finalNrm === 'on') === FV.useTransferNormal));
    requestFinalRender();
  }));

  // ---- 昼／夜（選んだ状態はブラウザの中にだけ残す） ----
  const nightBtn = document.getElementById('btn-night');
  function syncNight() {
    const on = document.documentElement.hasAttribute('data-night');
    if (nightBtn) { nightBtn.classList.toggle('active-pill', on); nightBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    requestFinalRender();
  }
  nightBtn?.addEventListener('click', () => {
    const on = !document.documentElement.hasAttribute('data-night');
    document.documentElement.toggleAttribute('data-night', on);
    try { localStorage.setItem('chara-viewer.night', on ? '1' : '0'); } catch { /* ignore */ }
    syncNight();
  });
  syncNight();

  // ---- 一覧 ----
  const listEl = document.getElementById('chara-list');
  for (const c of CHARAS) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chara'; b.dataset.id = c.id;
    const im = document.createElement('img');
    im.src = assetUrl(c, 'thumb.jpg'); im.alt = ''; im.width = 46; im.height = 46; im.loading = 'lazy';
    const nm = document.createElement('span');
    nm.className = 'nm'; nm.textContent = c.name;
    b.append(im, nm);
    b.addEventListener('click', () => select(c.id));
    li.append(b);
    listEl.append(li);
  }
  async function select(id) {
    if (!CHARAS.some((c) => c.id === id)) id = CHARAS[0].id;
    if (FV.want === id) return;
    FV.want = id;
    listEl.querySelectorAll('.chara').forEach((b) => {
      const on = b.dataset.id === id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    try { history.replaceState(null, '', `#${id}`); } catch { /* ignore */ }
    if (!FV.gl) return;
    emptyEl.textContent = '読み込み中...';
    emptyEl.hidden = false;
    try {
      await loadModel(id);
      if (FV.want !== id) return;
      emptyEl.hidden = true;
      resetFinalCamera();
    } catch {
      if (FV.want !== id) return;
      emptyEl.textContent = '読み込めませんでした';
    }
  }

  initFinal3D();
  resizeFinal3D();
  requestAnimationFrame(blinkStep);
  window.addEventListener('hashchange', () => select(location.hash.slice(1)));
  select(location.hash.slice(1));
  window.__viewer = FV; // 確認用
})();
