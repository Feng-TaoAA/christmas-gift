/* 火漆信封开场：
   - 点击整个信封：音乐由 main 启动，CSS 负责火漆裂开 / 3D 翻盖 / 卡片升起
   - 小型 Canvas2D 只画火漆碎屑与星尘光流；光流末端对齐主螺旋第一笔的屏幕位置
   - 树开始画线时由 Scene.onLineStart 调用 finish()，整个信封层从 DOM 彻底移除
*/
(function () {
  'use strict';
  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);

  function makeSprite(rgb) {
    const c = document.createElement('canvas');
    c.width = c.height = 48;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(24, 24, 0, 24, 24, 24);
    const [r, gg, b] = rgb;
    g.addColorStop(0, 'rgba(' + r + ',' + gg + ',' + b + ',1)');
    g.addColorStop(0.26, 'rgba(' + r + ',' + gg + ',' + b + ',0.62)');
    g.addColorStop(0.62, 'rgba(' + r + ',' + gg + ',' + b + ',0.12)');
    g.addColorStop(1, 'rgba(' + r + ',' + gg + ',' + b + ',0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 48, 48);
    return c;
  }

  function bezier(p0, p1, p2, p3, t) {
    const u = 1 - t, uu = u * u, tt = t * t;
    return {
      x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
      y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y
    };
  }

  CH.createEnvelope = function createEnvelope(opts) {
    opts = opts || {};
    const stage = document.getElementById('envStage');
    const btn = document.getElementById('envBtn');
    const seal = document.getElementById('envSeal');
    const fx = document.getElementById('envFx');
    const ctx = fx && fx.getContext ? fx.getContext('2d') : null;
    const sprites = [
      makeSprite([255, 206, 224]),
      makeSprite([255, 222, 192]),
      makeSprite([255, 240, 228])
    ];

    let removed = false, opened = false, active = false;
    let raf = 0, startAt = 0, lastT = 0, fallback = 0;
    let W = 1, H = 1, dpr = 1, ox = 0, oy = 0;
    let mouth = null, sealCenter = null, curve = null;
    let dust = [], flow = [];
    let emitDustAcc = 0, emitStreamAcc = 0;

    function measure() {
      if (!fx) return;
      const r = fx.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bw = Math.max(2, Math.round(W * dpr)), bh = Math.max(2, Math.round(H * dpr));
      if (fx.width !== bw || fx.height !== bh) { fx.width = bw; fx.height = bh; }
      ox = r.left; oy = r.top;
    }

    function buildCurve() {
      let raw = null;
      try { raw = opts.getAnchor ? opts.getAnchor() : null; } catch (e) { raw = null; }
      if (!raw) raw = { x: W * 0.78 + ox, y: H * 0.74 + oy, dx: -40, dy: 11 };
      const p3 = { x: raw.x - ox, y: raw.y - oy };
      let dx = raw.dx || 0, dy = raw.dy || 0;
      let dl = Math.hypot(dx, dy);
      if (dl < 0.001) {
        dx = p3.x - mouth.x; dy = p3.y - mouth.y;
        dl = Math.hypot(dx, dy) || 1;
      }
      dx /= dl; dy /= dl;
      const dist = Math.hypot(p3.x - mouth.x, p3.y - mouth.y);
      const back = Math.min(66, Math.max(24, dist * 0.25));
      const p2 = { x: p3.x - dx * back, y: p3.y - dy * back };
      // 控制点先从信口向右上方卷起（避开亮色信封纸，落在深色夜空里），再落到主螺旋第一笔的位置
      const p1 = {
        x: clamp(Math.max(mouth.x + 60, p3.x + 34), 16, W - 14),
        y: Math.max(22, mouth.y - Math.max(76, Math.abs(p3.y - mouth.y) * 0.42))
      };
      curve = [{ x: mouth.x, y: mouth.y }, p1, p2, p3];
    }

    function spawnDust() {
      if (!sealCenter) return;
      const a = rand(0, TAU), sp = rand(32, 145);
      dust.push({
        x: sealCenter.x + rand(-9, 9), y: sealCenter.y + rand(-9, 9),
        vx: Math.cos(a) * sp * 0.85, vy: Math.sin(a) * sp * 0.45 - rand(8, 42),
        g: rand(130, 220), life: rand(0.55, 1.0), life0: 1,
        size: rand(4, 9), ci: Math.random() < 0.55 ? 0 : (Math.random() < 0.6 ? 1 : 2),
        alpha: rand(0.4, 0.85)
      });
      const p = dust[dust.length - 1]; p.life0 = p.life;
    }

    function spawnFlow() {
      const ci = Math.random() < 0.45 ? 0 : (Math.random() < 0.7 ? 1 : 2);
      const glow = Math.random() < 0.16;
      flow.push({
        s: 0, speed: rand(0.82, 1.32),
        ci, size: glow ? rand(12, 22) : rand(5, 11),
        alpha: glow ? rand(0.16, 0.28) : rand(0.44, 0.86),
        phase: rand(0, TAU), wob: glow ? rand(0.4, 1.4) : rand(0.6, 2.0)
      });
    }

    function step(t, dt) {
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, fx.width, fx.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'lighter';

      // 火漆碎屑
      if (t >= 0.03 && t < 0.30) {
        emitDustAcc += dt * 230;
        while (emitDustAcc >= 1) { emitDustAcc -= 1; spawnDust(); }
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i];
        p.life -= dt;
        if (p.life <= 0) { dust.splice(i, 1); continue; }
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const a = clamp(p.life / p.life0, 0, 1) * p.alpha;
        ctx.globalAlpha = a;
        ctx.drawImage(sprites[p.ci], p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }

      // 从信封里漏出的星尘光流
      if (t >= 0.24 && t < 0.86) {
        emitStreamAcc += dt * 250;
        while (emitStreamAcc >= 1) { emitStreamAcc -= 1; spawnFlow(); }
      }
      // 极淡的星尘丝带，给粒子流一条可见的“流路”（不是硬线）
      if (curve) {
        const hs0 = clamp((t - 0.18) / 0.82, 0, 1);
        if (hs0 > 0.01) {
          ctx.save();
          ctx.globalAlpha = 0.10;
          ctx.strokeStyle = 'rgba(255,224,236,1)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(curve[0].x, curve[0].y);
          ctx.bezierCurveTo(curve[1].x, curve[1].y, curve[2].x, curve[2].y, curve[3].x, curve[3].y);
          ctx.stroke();
          ctx.restore();
        }
      }
      for (let i = flow.length - 1; i >= 0; i--) {
        const p = flow[i];
        p.s += p.speed * dt;
        if (p.s >= 1) { flow.splice(i, 1); continue; }
        const q = bezier(curve[0], curve[1], curve[2], curve[3], p.s);
        const q2 = bezier(curve[0], curve[1], curve[2], curve[3], Math.min(1, p.s + 0.012));
        let tx = q2.x - q.x, ty = q2.y - q.y;
        const tl = Math.hypot(tx, ty) || 1;
        const nx = -ty / tl, ny = tx / tl;
        const wob = Math.sin(p.s * 15 + p.phase) * p.wob;
        const x = q.x + nx * wob, y = q.y + ny * wob;
        const fade = Math.pow(Math.sin(Math.PI * clamp(p.s, 0, 1)), 0.55);
        ctx.globalAlpha = clamp(p.alpha * fade, 0, 1);
        ctx.drawImage(sprites[p.ci], x - p.size / 2, y - p.size / 2, p.size, p.size);
      }

      // 流光头部：在树画线开始前到达主螺旋起点
      if (curve) {
        const hs = clamp((t - 0.2) / 0.8, 0, 1);
        if (hs > 0) {
          const q = bezier(curve[0], curve[1], curve[2], curve[3], hs);
          const a = Math.min(1, Math.sin(Math.PI * hs) * 0.6 + 0.25);
          ctx.globalAlpha = 0.34 * a;
          const sz = 28;
          ctx.drawImage(sprites[0], q.x - sz / 2, q.y - sz / 2, sz, sz);
          ctx.globalAlpha = 0.7 * a;
          const sz2 = 9;
          ctx.drawImage(sprites[2], q.x - sz2 / 2, q.y - sz2 / 2, sz2, sz2);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    function frame(now) {
      if (!active) return;
      raf = requestAnimationFrame(frame);
      const t = (now - startAt) / 1000;
      const dt = clamp(t - lastT, 0.001, 0.05);
      lastT = t;
      step(t, dt);
    }

    function finish() {
      if (removed) return;
      removed = true;
      active = false;
      cancelAnimationFrame(raf);
      clearTimeout(fallback);
      window.removeEventListener('resize', onResize);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', onResize);
      if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
    }

    function onResize() { if (!removed && !opened) measure(); }
    window.addEventListener('resize', onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

    return {
      show() {
        if (!stage || removed) return;
        measure();
        stage.classList.add('is-visible');
        stage.setAttribute('aria-hidden', 'false');
      },
      open() {
        if (opened || removed || !stage) return false;
        opened = true;
        measure();
        const br = btn.getBoundingClientRect();
        const sr = seal ? seal.getBoundingClientRect() : br;
        mouth = { x: br.left + br.width * 0.5 - ox, y: br.top + br.height * 0.25 - oy };
        sealCenter = { x: sr.left + sr.width / 2 - ox, y: sr.top + sr.height / 2 - oy };
        buildCurve();
        stage.classList.add('is-opening');
        btn.setAttribute('aria-hidden', 'true');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, fx.width, fx.height);
        }
        dust = []; flow = []; emitDustAcc = 0; emitStreamAcc = 0; lastT = 0;
        active = true;
        startAt = performance.now();
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
        clearTimeout(fallback);
        fallback = setTimeout(finish, 1300);
        return true;
      },
      finish,
      isOpened: () => opened,
      getState() {
        return {
          present: !!(stage && stage.parentNode),
          visible: !!(stage && stage.classList.contains('is-visible')),
          opened,
          opening: !!(stage && stage.classList.contains('is-opening')),
          removed
        };
      }
    };
  };
})();
