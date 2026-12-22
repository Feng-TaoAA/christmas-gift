/* 时间星图：一屏叙事页
   - 上半屏：WebGL2 粒子星空 + 星尘丝带 + DOM 星点
   - 下半屏：当前节点卡片（照片 / 日期 / 短标题 / 2~3 句）
   - 交互：点星星、左右滑动、下一颗星、进度圆点；最后变成「还有一封信」
   - 低配（?fx=low）减少粒子；无 WebGL2 时回退 Canvas2D 星点绘制
*/
(function () {
  'use strict';

  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 0.82;

  // 浅玫瑰 / 藕粉 / 暖香槟 / 暖白（与前面场景统一）
  const PALETTE = [
    [1.0, 0.80, 0.89],
    [0.94, 0.66, 0.79],
    [1.0, 0.84, 0.68],
    [1.0, 0.92, 0.83],
    [0.72, 0.56, 0.78]
  ];

  // 节点轨迹：左下 → 右上的柔和 S 形星座弧线
  function starPoint(t) {
    t = clamp(t, 0, 1);
    return {
      x: 0.09 + 0.82 * t + 0.018 * Math.sin(Math.PI * 2 * t),
      y: 0.83 - 0.64 * t - 0.075 * Math.sin(Math.PI * t) + 0.055 * Math.sin(Math.PI * 2 * t)
    };
  }

  // ---------- 星图粒子数据 ----------
  function buildStarData(lowFx) {
    const nNebula = lowFx ? 8 : 18;
    const nBg = lowFx ? 190 : 480;
    const nDust = lowFx ? 42 : 104;
    const nRibbon = lowFx ? 1250 : 3100;
    const total = nNebula + nBg + nDust + nRibbon;
    const data = new Float32Array(total * 11);
    const items = [];
    let o = 0;
    function put(x, y, ci, size, phase, speed, depth, isMap, inten, param) {
      const c = PALETTE[ci];
      data[o] = x; data[o + 1] = y;
      data[o + 2] = c[0] * inten; data[o + 3] = c[1] * inten; data[o + 4] = c[2] * inten;
      data[o + 5] = size; data[o + 6] = phase; data[o + 7] = speed;
      data[o + 8] = depth; data[o + 9] = isMap ? 1 : 0;
      data[o + 10] = param || 0;
      o += 11;
      items.push({ x, y, ci, size, phase, speed, depth, isMap, inten, param: param || 0 });
    }
    // 极淡的玫瑰粉 / 藕紫星云团（大而柔的底层光斑）
    for (let i = 0; i < nNebula; i++) {
      const ci = i % 3 === 0 ? 0 : (i % 3 === 1 ? 4 : 1);
      const x = 0.10 + Math.random() * 0.80;
      const y = 0.10 + Math.random() * 0.76;
      put(x, y, ci, rand(90, 240), rand(0, TAU), rand(0.10, 0.25), rand(0.08, 0.22), 0, rand(0.009, 0.024), 0);
    }
    // 三层远景/中景/近景微星尘：由远及近尺寸、亮度、视差不同
    const nFar = Math.round(nBg * 0.55), nMid = Math.round(nBg * 0.34), nNear = nBg - nFar - nMid;
    for (let i = 0; i < nFar; i++) {
      const ci = Math.random() < 0.5 ? 3 : (Math.random() < 0.7 ? 0 : 2);
      put(Math.random(), Math.random(), ci, rand(0.45, 1.05), rand(0, TAU), rand(0.22, 0.8), rand(0.14, 0.4), 0, rand(0.18, 0.48));
    }
    for (let i = 0; i < nMid; i++) {
      const ci = Math.random() < 0.55 ? 3 : (Math.random() < 0.6 ? 0 : 2);
      let inten = rand(0.32, 0.72);
      if (Math.random() < 0.06) inten *= 1.3;
      put(Math.random(), Math.random(), ci, rand(0.75, 1.65), rand(0, TAU), rand(0.35, 1.25), rand(0.55, 1.0), 0, inten);
    }
    for (let i = 0; i < nNear; i++) {
      const ci = Math.random() < 0.5 ? 0 : (Math.random() < 0.6 ? 2 : 1);
      put(Math.random(), Math.random(), ci, rand(1.3, 2.5), rand(0, TAU), rand(0.25, 0.75), rand(1.0, 1.5), 0, rand(0.10, 0.24));
    }
    // 近处星尘：大而虚，低亮度，景深漂移更明显
    for (let i = 0; i < nDust; i++) {
      const ci = Math.random() < 0.5 ? 0 : (Math.random() < 0.7 ? 2 : 1);
      put(Math.random(), Math.random(), ci, rand(6, 21), rand(0, TAU), rand(0.18, 0.5), rand(1.05, 1.8), 0, rand(0.032, 0.095), 0);
    }
    // 星尘丝带：沿 S 形曲线做高斯扩散；记录参数 t 供着色器区分已看/当前/未解锁段
    for (let i = 0; i < nRibbon; i++) {
      const t = Math.random();
      const p = starPoint(t);
      const e = 0.002;
      const p1 = starPoint(Math.min(1, t + e)), p0 = starPoint(Math.max(0, t - e));
      let tx = p1.x - p0.x, ty = p1.y - p0.y;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const nx = -ty, ny = tx;
      const thread = Math.random() < 0.28;
      const wide = !thread && Math.random() < 0.18;
      const sigma = thread ? rand(0.0015, 0.0045) : (wide ? rand(0.026, 0.062) : rand(0.005, 0.015));
      let x = p.x + nx * gauss() * sigma + rand(-0.003, 0.003);
      let y = p.y + ny * gauss() * sigma + rand(-0.003, 0.003);
      const ci = Math.random() < 0.48 ? 0 : (Math.random() < 0.72 ? 2 : 1);
      let inten = thread ? rand(0.10, 0.24) : (wide ? rand(0.026, 0.064) : rand(0.20, 0.52));
      if (!wide && !thread && Math.random() < 0.06) inten *= 1.3;
      const sz = thread ? rand(0.9, 1.8) : (wide ? rand(1.8, 4.8) : rand(0.65, 1.75));
      put(x, y, ci, sz, rand(0, TAU), rand(0.35, 1.15), rand(0.10, 0.42), 1, inten, t);
    }
    return { data, items };
  }

  // ---------- WebGL2 星图渲染 ----------
  const VS_OK = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec3 aColor;
layout(location=2) in vec3 aData;
layout(location=3) in float aDepth;
layout(location=4) in float aMap;
layout(location=5) in float aParam;
uniform vec2 uRes;
uniform vec4 uMapRect;
uniform float uDpr, uTime, uPassScale, uPassAlpha, uMaxPoint, uParX, uParY;
uniform float uCurT, uPrevT, uFlowPos;
out vec3 vColor;
void main() {
  vec2 bgPos = aPos * uRes;
  vec2 mapPos = uMapRect.xy + aPos * uMapRect.zw;
  vec2 base = mix(bgPos, mapPos, aMap);
  // 星轨保留一点纵深视差，背景星尘视差更明显
  base += vec2(uParX, uParY) * aDepth * mix(1.0, 0.32, aMap);
  vec2 ndc = vec2(base.x / uRes.x * 2.0 - 1.0, 1.0 - base.y / uRes.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  float tw = 0.70 + 0.30 * sin(uTime * aData.z + aData.y);
  vec3 col = aColor;
  float alphaMul = 1.0;
  if (aMap > 0.5) {
    float curEdge = uCurT + 0.012;
    float visited = step(aParam, uPrevT);
    float current = step(uPrevT, aParam) * step(aParam, curEdge);
    float future = step(curEdge, aParam);
    // 已看过段：淡暖香槟；未解锁段：极淡藕紫雾状隐线
    vec3 champ = vec3(1.0, 0.84, 0.67);
    col = mix(col, champ, visited * 0.55 + current * 0.40);
    float ripple = 0.72 + 0.28 * sin(uTime * 1.35 - aParam * 38.0);
    float flow = exp(-pow((aParam - uFlowPos) * 17.0, 2.0));
    col = mix(col, vec3(0.68, 0.58, 0.80), future * 0.50);
    alphaMul = mix(alphaMul, 0.26 + 0.10 * ripple, future);
    alphaMul = mix(alphaMul, 0.94 * (0.86 + 0.14 * ripple), visited);
    alphaMul = mix(alphaMul, 1.04 * (0.86 + 0.14 * ripple) + flow * 0.95, current);
  }
  float size = aData.x * (0.80 + 0.35 * tw) * uDpr * uPassScale;
  gl_PointSize = max(1.0, min(size, uMaxPoint));
  vColor = col * (tw * uPassAlpha * alphaMul);
}`;
  const FS = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  float a = exp(-d2 * 4.2) - 0.015;
  a = max(a, 0.0) * smoothstep(1.0, 0.78, sqrt(d2));
  outColor = vec4(vColor * a, a);
}`;

  function initGL(canvas, lowFx) {
    let gl = null;
    try {
      gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    } catch (e) { gl = null; }
    if (!gl) return null;
    function compile(type, src) {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); return null; }
      return s;
    }
    const vs = compile(gl.VERTEX_SHADER, VS_OK);
    const fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    const U = {};
    for (const n of ['uRes', 'uMapRect', 'uDpr', 'uTime', 'uPassScale', 'uPassAlpha', 'uMaxPoint', 'uParX', 'uParY', 'uCurT', 'uPrevT', 'uFlowPos']) {
      U[n] = gl.getUniformLocation(prog, n);
    }
    const maxPoint = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) || [1, 64])[1] || 64;
    return { gl, prog, U, maxPoint };
  }

  CH.createStarMap = function createStarMap(opts) {
    const nodes = (opts.nodes || []).filter((n) => n && n.image);
    const pageEl = document.getElementById('starPage');
    const mapEl = document.getElementById('starMap');
    const nodeWrap = document.getElementById('starNodes');
    const cardEl = document.getElementById('starCard');
    const imgEl = document.getElementById('starImg');
    const dateEl = document.getElementById('starDate');
    const titleEl = document.getElementById('starTitle');
    const textEl = document.getElementById('starText');
    const dotsEl = document.getElementById('starDots');
    const nextBtn = document.getElementById('starNext');
    const prevBtn = document.getElementById('starPrev');
    const backBtn = document.getElementById('starBack');
    const bridgeSvg = document.getElementById('starBridge');
    const bridgeLine = document.getElementById('starBridgeLine');
    const bridgeGlow = document.getElementById('starBridgeGlow');
    let canvas = document.getElementById('starCanvas');
    const lowFx = (() => { try { return new URLSearchParams(location.search).get('fx') === 'low'; } catch (e) { return false; } })();
    const n = nodes.length;

    // ---- DOM：星点 & 进度点 ----
    const nodeButtons = [];
    const dotButtons = [];
    nodeWrap.innerHTML = '';
    dotsEl.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      const t = n <= 1 ? 0.5 : i / (n - 1);
      const p = starPoint(t);
      // 节点处曲线切线方向，用于已看过星星的尾迹朝向
      const ta = starPoint(Math.max(0, t - 0.02)), tb = starPoint(Math.min(1, t + 0.02));
      const tailAngle = Math.atan2(tb.y - ta.y, tb.x - ta.x) * 180 / Math.PI;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'star-node';
      b.style.left = (p.x * 100).toFixed(2) + '%';
      b.style.top = (p.y * 100).toFixed(2) + '%';
      b.style.setProperty('--tail-angle', tailAngle.toFixed(1) + 'deg');
      b.setAttribute('aria-label', nd.date + ' ' + (nd.title || ''));
      b.innerHTML = '<span class="s-halo"></span><span class="s-orbit"></span><span class="s-tail"></span><span class="s-core"></span>';
      b.addEventListener('click', (e) => { e.preventDefault(); goTo(i, true); });
      nodeWrap.appendChild(b);
      nodeButtons.push(b);
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'star-dot';
      d.setAttribute('aria-label', '第 ' + (i + 1) + ' 颗星');
      d.addEventListener('click', (e) => { e.preventDefault(); goTo(i, true); });
      dotsEl.appendChild(d);
      dotButtons.push(d);
    }

    let idx = 0;
    let visited = new Set(n ? [0] : []);
    let isOpenFlag = false;
    let active = false;
    let raf = 0;
    let glState = null;
    let ctx2d = null;
    let sprites = null;
    let glTried = false;
    let data = null, items = null;
    let vw = 1, vh = 1, dpr = 1;
    let mapRect = [0, 0, 1, 1];
    let parX = 0, parY = 0, parTX = 0, parTY = 0;
    let lastNow = 0;
    let drag = null;
    let suppressClick = 0;
    let switchT = 1;
    let fromT = 0;
    let flowPos = 0;
    let curT = 0, prevT = 0;
    let lastFrameT = 0;

    function markVisited() { if (idx >= 0) visited.add(idx); }

    function updateChrome() {
      for (let i = 0; i < n; i++) {
        const cur = i === idx;
        nodeButtons[i].classList.toggle('is-current', cur);
        nodeButtons[i].classList.toggle('is-visited', !cur && visited.has(i));
        nodeButtons[i].setAttribute('aria-current', cur ? 'true' : 'false');
        dotButtons[i].classList.toggle('is-current', cur);
        dotButtons[i].classList.toggle('is-visited', !cur && visited.has(i));
      }
      if (prevBtn) prevBtn.disabled = idx <= 0;
      if (nextBtn) nextBtn.textContent = idx >= n - 1 ? '还有一封信' : '下一颗星';
      const nd = nodes[idx];
      if (!nd) return;
      if (dateEl) dateEl.textContent = nd.date || '';
      if (titleEl) titleEl.textContent = nd.title || '';
      if (textEl) textEl.textContent = nd.text || '';
      if (imgEl) {
        imgEl.classList.remove('is-loaded');
        imgEl.onload = () => imgEl.classList.add('is-loaded');
        imgEl.onerror = () => imgEl.classList.add('is-loaded');
        imgEl.style.objectPosition = nd.position || '50% 50%';
        imgEl.src = nd.image;
        imgEl.alt = nd.alt || nd.title || '';
        // iOS/微信下缓存命中时 load 事件可能不触发：立即检查一次并加兜底
        if (imgEl.complete && imgEl.naturalWidth > 0) imgEl.classList.add('is-loaded');
        setTimeout(() => {
          if (imgEl.complete && imgEl.naturalWidth > 0) imgEl.classList.add('is-loaded');
        }, 350);
      }
      if (cardEl) {
        cardEl.classList.remove('is-enter');
        void cardEl.offsetWidth;
        cardEl.classList.add('is-enter');
      }
      updateBridge();
      setTimeout(updateBridge, 70);
    }

    function goTo(i, fromUser) {
      if (!n) return;
      i = clamp(Math.floor(i), 0, n - 1);
      if (i === idx) return;
      markVisited();
      const oldT = n <= 1 ? 0 : idx / (n - 1);
      idx = i;
      visited.add(idx);
      fromT = oldT;
      switchT = 0;
      const nb = nodeButtons[idx];
      if (nb) {
        nb.classList.remove('is-arriving');
        void nb.offsetWidth;
        nb.classList.add('is-arriving');
        setTimeout(() => nb.classList.remove('is-arriving'), 850);
      }
      updateChrome();
    }
    function next() {
      if (idx < n - 1) goTo(idx + 1, true);
    }
    function prev() {
      if (idx > 0) goTo(idx - 1, true);
    }
    function onNextClick() {
      if (!isOpenFlag) return;
      if (idx >= n - 1) {
        if (opts.onLetter) opts.onLetter();
      } else next();
    }
    nextBtn && nextBtn.addEventListener('click', onNextClick);
    prevBtn && prevBtn.addEventListener('click', prev);
    backBtn && backBtn.addEventListener('click', () => { if (opts.onBackGallery) opts.onBackGallery(); });

    // 左右滑动切换（从非按钮区域开始）
    pageEl.addEventListener('pointerdown', (e) => {
      if (!isOpenFlag) return;
      if (e.target && e.target.closest && e.target.closest('button')) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    pageEl.addEventListener('pointerup', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = null;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        suppressClick = performance.now() + 250;
        if (dx < 0) next(); else prev();
      }
    });
    pageEl.addEventListener('pointercancel', () => { drag = null; });
    pageEl.addEventListener('pointermove', (e) => {
      if (!isOpenFlag) return;
      parTX = ((e.clientX / Math.max(1, vw)) - 0.5) * 16;
      parTY = ((e.clientY / Math.max(1, vh)) - 0.5) * 10;
    });
    pageEl.addEventListener('pointerleave', () => { parTX = 0; parTY = 0; });
    window.addEventListener('keydown', (e) => {
      if (!isOpenFlag) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
      else if (e.key === 'Escape') { e.preventDefault(); if (opts.onBackGallery) opts.onBackGallery(); }
    });

    function measure() {
      if (!pageEl) return;
      const pr = pageEl.getBoundingClientRect();
      const mr = mapEl.getBoundingClientRect();
      vw = Math.max(1, Math.round(pr.width));
      vh = Math.max(1, Math.round(pr.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (lowFx) dpr = Math.min(dpr, 1.5);
      mapRect = [mr.left - pr.left, mr.top - pr.top, Math.max(1, mr.width), Math.max(1, mr.height)];
      const bw = Math.max(2, Math.round(vw * dpr)), bh = Math.max(2, Math.round(vh * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw; canvas.height = bh;
      }
      if (glState) glState.gl.viewport(0, 0, bw, bh);
      updateBridge();
    }

    // 当前星 → 卡片顶部的极淡垂落星尘光丝
    function updateBridge() {
      if (!bridgeLine || !bridgeGlow || !cardEl || !nodeButtons.length || !nodeButtons[idx]) return;
      const pr = pageEl.getBoundingClientRect();
      const sr = nodeButtons[idx].getBoundingClientRect();
      const cr = cardEl.getBoundingClientRect();
      const sx = sr.left + sr.width / 2 - pr.left;
      const sy = sr.top + sr.height / 2 - pr.top;
      const ex = clamp(sx, cr.left - pr.left + 28, cr.right - pr.left - 28);
      const ey = cr.top - pr.top + 2;
      const cx = sx + (ex - sx) * 0.28;
      const cy = sy + (ey - sy) * 0.62;
      const d = 'M ' + sx.toFixed(1) + ' ' + sy.toFixed(1) +
        ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) +
        ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1);
      bridgeLine.setAttribute('d', d);
      bridgeGlow.setAttribute('d', d);
    }

    function initRender() {
      if (glTried) return;
      glTried = true;
      const built = buildStarData(lowFx);
      data = built.data; items = built.items;
      const gs = initGL(canvas, lowFx);
      if (gs) {
        glState = gs;
        const gl = gs.gl;
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        const stride = 11 * 4;
        const attr = (loc, size, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); };
        attr(0, 2, 0); attr(1, 3, 8); attr(2, 3, 20); attr(3, 1, 32); attr(4, 1, 36); attr(5, 1, 40);
        gl.bindVertexArray(null);
        glState.vao = vao; glState.count = data.length / 11;
      } else {
        // 无 WebGL2：用 Canvas2D 柔和星点回退（与 GL 数据同源）
        const fresh = canvas.cloneNode(false);
        if (canvas.parentNode) canvas.parentNode.replaceChild(fresh, canvas);
        canvas = fresh;
        ctx2d = canvas.getContext('2d');
        sprites = PALETTE.map((c) => {
          const s = document.createElement('canvas'); s.width = s.height = 64;
          const x = s.getContext('2d');
          const r = Math.round(c[0] * 255), g = Math.round(c[1] * 255), b = Math.round(c[2] * 255);
          const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
          grad.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',1)');
          grad.addColorStop(0.22, 'rgba(' + r + ',' + g + ',' + b + ',0.72)');
          grad.addColorStop(0.52, 'rgba(' + r + ',' + g + ',' + b + ',0.20)');
          grad.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
          x.fillStyle = grad; x.fillRect(0, 0, 64, 64);
          return s;
        });
        measure();
      }
    }

    function renderGL(now, t) {
      const gs = glState;
      const gl = gs.gl;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(gs.prog);
      gl.uniform2f(gs.U.uRes, vw, vh);
      gl.uniform4f(gs.U.uMapRect, mapRect[0], mapRect[1], mapRect[2], mapRect[3]);
      gl.uniform1f(gs.U.uDpr, dpr);
      gl.uniform1f(gs.U.uTime, t);
      gl.uniform1f(gs.U.uMaxPoint, gs.maxPoint);
      gl.uniform1f(gs.U.uParX, parX);
      gl.uniform1f(gs.U.uParY, parY);
      gl.uniform1f(gs.U.uCurT, curT);
      gl.uniform1f(gs.U.uPrevT, prevT);
      gl.uniform1f(gs.U.uFlowPos, flowPos);
      gl.bindVertexArray(gs.vao);
      // 柔光层：放大、低透明度
      gl.uniform1f(gs.U.uPassScale, lowFx ? 2.2 : 2.9);
      gl.uniform1f(gs.U.uPassAlpha, lowFx ? 0.16 : 0.19);
      gl.drawArrays(gl.POINTS, 0, gs.count);
      // 核心层
      gl.uniform1f(gs.U.uPassScale, 1.0);
      gl.uniform1f(gs.U.uPassAlpha, 1.0);
      gl.drawArrays(gl.POINTS, 0, gs.count);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }

    function render2D() {
      const ctx = ctx2d;
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      const t = lastNow / 1000;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        let px = it.isMap ? mapRect[0] + it.x * mapRect[2] : it.x * vw;
        let py = it.isMap ? mapRect[1] + it.y * mapRect[3] : it.y * vh;
        px += parX * it.depth * (it.isMap ? 0.32 : 1);
        py += parY * it.depth * (it.isMap ? 0.32 : 1);
        const tw = 0.70 + 0.30 * Math.sin(t * it.speed + it.phase);
        const size = it.size * (0.8 + 0.35 * tw) * 2.6;
        let alpha = it.inten * tw * 1.25;
        let ci = it.ci;
        if (it.isMap) {
          if (it.param > curT + 0.012) alpha *= 0.34;
          else if (it.param <= prevT) alpha *= 0.95;
          else {
            const flow = Math.exp(-Math.pow((it.param - flowPos) * 17, 2));
            alpha *= 1.05 + flow * 0.9;
            if (ci === 0) ci = 2;
          }
        }
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.drawImage(sprites[ci], px - size / 2, py - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    function frame(now) {
      if (!active) return;
      raf = requestAnimationFrame(frame);
      lastNow = now;
      const t = now / 1000;
      const dt = lastFrameT ? Math.min(0.05, Math.max(0.001, (now - lastFrameT) / 1000)) : 0.016;
      lastFrameT = now;
      curT = n <= 1 ? 0 : idx / (n - 1);
      prevT = n <= 1 ? 0 : Math.max(0, idx - 1) / (n - 1);
      if (switchT < 1) {
        switchT = Math.min(1, switchT + dt / 0.7);
        const e = switchT * switchT * (3 - 2 * switchT);
        flowPos = fromT + (curT - fromT) * e;
      } else {
        const f = (t * 0.17) % 1;
        flowPos = prevT + (curT - prevT) * f;
      }
      // 视差缓动 + 很轻的自动漂移
      parX += (parTX + Math.sin(t * 0.16) * 5 - parX) * 0.055;
      parY += (parTY + Math.cos(t * 0.12) * 3 - parY) * 0.055;
      if (glState) renderGL(now, t);
      else render2D();
    }

    function onResize() { if (isOpenFlag) measure(); }
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 140));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

    // 预加载节点图片
    for (const nd of nodes) {
      const im = new Image();
      im.src = nd.image;
    }

    return {
      open() {
        if (!pageEl || !n) return;
        markVisited();
        idx = 0;
        visited = new Set([0]);
        switchT = 1; fromT = 0; flowPos = 0; lastFrameT = 0;
        updateChrome();
        isOpenFlag = true;
        pageEl.classList.add('is-open');
        pageEl.setAttribute('aria-hidden', 'false');
        initRender();
        measure();
        active = true;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      },
      close() {
        isOpenFlag = false;
        active = false;
        cancelAnimationFrame(raf);
        if (pageEl) {
          pageEl.classList.remove('is-open');
          pageEl.setAttribute('aria-hidden', 'true');
        }
        drag = null;
      },
      isOpen: () => isOpenFlag,
      getState() {
        return {
          open: isOpenFlag, index: idx, count: n,
          dates: nodes.map((x) => x.date),
          images: nodes.map((x) => x.image),
          titles: nodes.map((x) => x.title),
          currentDate: nodes[idx] && nodes[idx].date,
          currentTitle: nodes[idx] && nodes[idx].title,
          currentText: nodes[idx] && nodes[idx].text,
          visited: [...visited],
          nextLabel: nextBtn ? nextBtn.textContent : '',
          dots: dotsEl ? dotsEl.children.length : 0,
          hasBack: !!backBtn,
          renderer: glState ? 'webgl2' : (ctx2d ? 'canvas2d' : 'none')
        };
      }
    };
  };
})();
