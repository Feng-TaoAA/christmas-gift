/* ============================================================
   场景与动画核心：
   - 伪 3D 相机（Y 轴旋转 + 轻微俯视 + 透视投影）
   - 光尘 / 雪 / 礼盒火花
   - 主线绘树 → 粒子爆开 → 粒子聚成圣诞树 → 照片挂件
   - 手指拖动旋转（带惯性）、闲置自动慢转
   ============================================================ */
(function () {
  'use strict';

  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
  const smooth = (t) => t * t * (3 - 2 * t);
  const rand = (a, b) => a + Math.random() * (b - a);
  const gauss = () => {
    // 近似正态分布，够用且便宜
    return (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 0.82;
  };

  // ---------------- 可调参数（尺寸、节奏、配色权重） ----------------
  const G = {
    bottomY: -1.24,
    topY: 1.20,
    baseR: 0.94,
    tiers: 8,              // 8 层伞状松枝裙摆
    tierTop: 0.76,          // 每层顶部收窄比例
    tierSkirt: 0.30,        // 每层底部外扩幅度（向下垂落的裙摆）
    tierCurve: 1.4,
    turns: 3.45,
    startAngle: 0.55,
    starY: 1.50,
    dist: 4.4,
    pitch: 0.10,

    openDur: 1.0,          // 拆信 → 树开始画线：约 1 秒
    lineDur: 3.0,
    burstDur: 0.65,
    formStart: 0.65,
    formDur: 1.3,
    settleDur: 2.0,
    photoStart: 2.2,
    photoStagger: 0.10,
    photoDropDur: 0.72,
    readyExtra: 0.14,

    maxPhotoW: 0.28,
    maxPhotoH: 0.33,
    stringLen: 0.08,
    photoT0: 0.11,
    photoT1: 0.90,

    autoSpeed: 0.105,       // 待机自动旋转速度（弧度/秒）
    autoResumeDelay: 0.9,   // 停止拖动后多久恢复自动旋转
    particlePool: 76000
  };

  // 参考图那种很轻的灰粉 / 柔粉：0 近白粉 → 6 豆沙粉；饱和度刻意压低，7 号香槟金只给极少量灯点
  const COLORS = ['#fde6f1', '#f6d3e3', '#efc0d6', '#e7acc7', '#dc98b8', '#cb84a8', '#b67095'];
  const SPRITE_COLORS = COLORS.concat(['#fff1f8']);

  function pickWeighted(weights) {
    let r = Math.random();
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) return i;
    }
    return weights.length - 1;
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function makeGlowSprite(hex) {
    const [r, g, b] = hexToRgb(hex);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',1)');
    grd.addColorStop(0.2, 'rgba(' + r + ',' + g + ',' + b + ',0.66)');
    grd.addColorStop(0.48, 'rgba(' + r + ',' + g + ',' + b + ',0.2)');
    grd.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    x.fillStyle = grd;
    x.fillRect(0, 0, 64, 64);
    return c;
  }

  function pickTreeColor(t, type, radRatio) {
    // 树芯偏亮白粉，形成层次干净的发光核心
    if (type === 2) {
      const r = Math.random();
      return r < 0.66 ? 0 : r < 0.92 ? 1 : 2;
    }
    // 参考图是从上到下都明亮的浅粉：整体压到最浅的 0~3 档，避免下半部发暗、发空
    let level = 0.7 + (1 - t) * 2.4 + rand(-0.45, 0.45);
    if (type === 1) level -= 0.5;
    // 最外层的树裙边缘提亮一点，轮廓会更清晰漂亮
    if (radRatio > 0.985) level -= 0.3;
    return Math.round(clamp(level, 0, 6));
  }

  // ---------------- 树形几何 ----------------
  function coneRadius(t) {
    return G.baseR * Math.pow(Math.max(0, 1 - t), 1.04);
  }
  // 8 层伞状裙摆的基本包络（与 WebGL2 渲染器保持一致，向外还有枝瓣与游离星尘）
  function treeRadius(t) {
    const base = coneRadius(t);
    if (base <= 0) return 0;
    const u = clamp(t, 0, 0.999999) * G.tiers;
    const f = u - Math.floor(u);
    return base * (G.tierTop + G.tierSkirt * Math.pow(1 - f, G.tierCurve));
  }
  function spiralAngle(t) {
    return G.startAngle + t * G.turns * TAU;
  }
  function linePoint(t) {
    const r = coneRadius(t);
    const a = spiralAngle(t);
    return { x: Math.cos(a) * r, y: lerp(G.bottomY, G.topY, t), z: Math.sin(a) * r, a, r };
  }
  // 第二根内圈螺旋
  function linePoint2(t) {
    const p = linePoint(t);
    const k = 0.89;
    return { x: p.x * k, y: p.y, z: p.z * k, a: p.a, r: p.r * k };
  }
  // 主线上伸出的短枝
  function twigPoint(t) {
    const p = linePoint(t);
    return {
      x: p.x + Math.cos(p.a) * 0.11,
      y: p.y + 0.04,
      z: p.z + Math.sin(p.a) * 0.11,
      a: p.a,
      r: p.r
    };
  }

  function makeParticles(count) {
    const list = new Array(count);
    for (let i = 0; i < count; i++) {
      const roll = Math.random();
      let t, ang, rad, type;
      if (roll < 0.52) {
        // 树冠表面：下密上疏；一小部分粒子聚在每层底部，勾出层层裙摆
        t = 1 - Math.sqrt(Math.random()); // 按锥面面积均匀分布，避免上部过密发白、下部发空
        if (Math.random() < 0.26) {
          const tier = Math.floor(Math.random() * G.tiers);
          t = (tier + rand(0.0, 0.11)) / G.tiers;
        }
        ang = Math.random() * TAU;
        rad = treeRadius(t) * rand(0.972, 1.045);
        type = 0;
      } else if (roll < 0.76) {
        // 沿主线缠绕的“松针光带”
        t = 1 - Math.sqrt(Math.random());
        ang = spiralAngle(t) + gauss() * 0.13;
        rad = treeRadius(t) * rand(0.965, 1.045);
        type = 1;
      } else {
        // 树身内部的暗火
        t = 1 - Math.sqrt(Math.random());
        ang = Math.random() * TAU;
        rad = treeRadius(t) * Math.pow(Math.random(), 0.55) * 0.78;
        type = 2;
      }
      const ty = lerp(G.bottomY, G.topY, t) + rand(-0.012, 0.012);
      const tx = Math.cos(ang) * rad;
      const tz = Math.sin(ang) * rad;

      // 爆开的起点：整条主线上随机一点
      const lp = linePoint(Math.random());
      const sx = lp.x + rand(-0.02, 0.02);
      const sy = lp.y + rand(-0.02, 0.02);
      const sz = lp.z + rand(-0.02, 0.02);
      const rl = Math.hypot(lp.x, lp.z) || 1;
      let dx = (lp.x / rl) * rand(0.35, 1.05) + rand(-0.5, 0.5);
      let dy = rand(-0.55, 0.65) + 0.12;
      let dz = (lp.z / rl) * rand(0.35, 1.05) + rand(-0.5, 0.5);
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const speed = rand(0.14, 0.46) * (type === 1 ? 1.1 : 1);
      const bex = sx + dx * speed;
      const bey = sy + dy * speed - 0.12;
      const bez = sz + dz * speed;

      // 汇聚时绕一下的侧向分量
      const vx = tx - bex, vz = tz - bez;
      const vl = Math.hypot(vx, vz) || 1;
      const swSide = Math.random() < 0.5 ? -1 : 1;
      const swx = (-vz / vl) * swSide;
      const swz = (vx / vl) * swSide;
      const swAmp = rand(0.025, 0.11);

      // 颜色与大小：同一套粉色按高度渐变，树芯偏亮白粉
      let color = pickTreeColor(t, type, type === 2 ? 0.5 : rad / Math.max(0.0001, treeRadius(t)));
      let rw = rand(0.0029, 0.0072) * (type === 1 ? 1.12 : 1);
      let bulb = false;
      const bulbChance = type === 1 ? 0.022 : 0.009;
      if (Math.random() < bulbChance) {
        bulb = true;
        const r = Math.random();
        color = r < 0.10 ? 7 : r < 0.35 ? 0 : r < 0.6 ? 1 : r < 0.85 ? 2 : 3;
        rw = rand(0.0095, 0.0155);
      }
      if (!bulb) rw *= 1 + 0.05 * t; // 顶部粒子稍微大一点，弥补上部稀疏、发暗

      list[i] = {
        tx, ty, tz,
        sx, sy, sz,
        bex, bey, bez,
        dx, dy, dz, speed,
        swx, swz, swAmp,
        rw, color, type, bulb,
        phase: Math.random() * TAU,
        twSpeed: rand(1.1, 3.0),
        twAmp: rand(0.1, 0.34)
      };
    }
    return list;
  }

  // ---------------- WebGL 粒子数据 ----------------
  // 每个粒子 20 个 float：target(3) start(3) end(3) swirl(3) color(4) data(4)
  function makeGLParticles(count) {
    const data = new Float32Array(count * 20);
    const palette = SPRITE_COLORS.map((h) => hexToRgb(h).map((v) => v / 255));

    for (let i = 0; i < count; i++) {
      const roll = Math.random();
      let t, ang, rad, type, radRatio;
      if (roll < 0.52) {
        t = 1 - Math.sqrt(Math.random()); // 按锥面面积均匀分布，避免上部过密发白、下部发空
        if (Math.random() < 0.26) {
          const tier = Math.floor(Math.random() * G.tiers);
          t = (tier + rand(0.0, 0.11)) / G.tiers;
        }
        ang = Math.random() * TAU;
        const tr = treeRadius(t);
        rad = tr * rand(0.972, 1.045);
        radRatio = tr > 0.0001 ? rad / tr : 1;
        type = 0;
      } else if (roll < 0.76) {
        t = 1 - Math.sqrt(Math.random());
        ang = spiralAngle(t) + gauss() * 0.13;
        const tr = treeRadius(t);
        rad = tr * rand(0.965, 1.045);
        radRatio = tr > 0.0001 ? rad / tr : 1;
        type = 1;
      } else {
        t = 1 - Math.sqrt(Math.random());
        ang = Math.random() * TAU;
        rad = treeRadius(t) * Math.pow(Math.random(), 0.55) * 0.78;
        radRatio = 0.5;
        type = 2;
      }

      const ty = lerp(G.bottomY, G.topY, t) + rand(-0.012, 0.012);
      const tx = Math.cos(ang) * rad;
      const tz = Math.sin(ang) * rad;

      // 爆开起点：主线上随机一点
      const lp = linePoint(Math.random());
      const sx = lp.x + rand(-0.02, 0.02);
      const sy = lp.y + rand(-0.02, 0.02);
      const sz = lp.z + rand(-0.02, 0.02);
      const rl = Math.hypot(lp.x, lp.z) || 1;
      let dx = (lp.x / rl) * rand(0.35, 1.05) + rand(-0.5, 0.5);
      let dy = rand(-0.55, 0.65) + 0.12;
      let dz = (lp.z / rl) * rand(0.35, 1.05) + rand(-0.5, 0.5);
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const speed = rand(0.14, 0.46) * (type === 1 ? 1.1 : 1);
      const ex = sx + dx * speed;
      const ey = sy + dy * speed - 0.12;
      const ez = sz + dz * speed;

      // 汇聚时的侧向绕行
      const vx = tx - ex, vz = tz - ez;
      const vl = Math.hypot(vx, vz) || 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const swAmp = rand(0.025, 0.11);
      const swx = (-vz / vl) * side * swAmp;
      const swz = (vx / vl) * side * swAmp;

      // 颜色、大小、闪烁
      let color = pickTreeColor(t, type, radRatio);
      let rw = rand(0.0029, 0.0072) * (type === 1 ? 1.12 : 1);
      const bulbChance = type === 1 ? 0.022 : 0.009;
      let isBulb = false;
      if (Math.random() < bulbChance) {
        isBulb = true;
        const r = Math.random();
        color = r < 0.10 ? 7 : r < 0.35 ? 0 : r < 0.6 ? 1 : r < 0.85 ? 2 : 3;
        rw = rand(0.0095, 0.0155);
      }
      if (!isBulb) rw *= 1 + 0.05 * t;
      const c = palette[color];

      const o = i * 20;
      data[o] = tx; data[o + 1] = ty; data[o + 2] = tz;
      data[o + 3] = sx; data[o + 4] = sy; data[o + 5] = sz;
      data[o + 6] = ex; data[o + 7] = ey; data[o + 8] = ez;
      data[o + 9] = swx; data[o + 10] = 0; data[o + 11] = swz;
      data[o + 12] = c[0]; data[o + 13] = c[1]; data[o + 14] = c[2]; data[o + 15] = 1;
      data[o + 16] = rw; data[o + 17] = Math.random() * TAU; data[o + 18] = rand(1.1, 3.0); data[o + 19] = rand(0.1, 0.34);
    }
    return data;
  }

  // ---------------- 场景类 ----------------
  CH.Scene = function Scene(opts) {
    this.opts = opts || {};
    this.canvas = document.getElementById('fx');
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    this.boxWrap = document.getElementById('box');

    this.w = 390;
    this.h = 844;
    this.dpr = 1;
    this.focal = 400;
    this.cx = 195;
    this.cy = 422;
    this.topPad = 60;
    this.bottomPad = 46;
    this.sidePad = 24;

    this.phase = 'gate';
    this.suspended = false;
    this.phaseT = 0;
    this.time = 0;
    this.lineProgress = 0;
    this.strokeMain = 0;
    this.strokeSecond = 0;
    this.strokeStar = 0;
    this.yaw = 0;
    this.autoYaw = 0;
    this.yawUser = 0;
    this.yawVel = 0;
    this.autoBlend = 0;
    this.dragging = false;
    this.viewerLocked = false;
    this.lastInteract = -10;

    this.cam = { tx: 0, ty: 0, tz: 0, zoom: 1 };
    this._cosYaw = 1;
    this._sinYaw = 0;
    this._cosPitch = Math.cos(G.pitch);
    this._sinPitch = Math.sin(G.pitch);
    this._focalZoom = this.focal;
    this._last = 0;
    this._readyFired = false;
    this._bulbBuf = [];
    this._perfT = 0;
    this._perfN = 0;
    this.fps = 0;
    this.glInitTried = false;
    this.webgl = null;
    this.glBaseCount = 0;
    this.glPoolCount = 0;
    this.glDrawCount = 0;
    this.gl2 = null;
    this.gl2Tried = false;
    this.glCanvas = document.getElementById('glfx');

    // 光晕贴图（不同颜色）
    this.sprites = SPRITE_COLORS.map(makeGlowSprite);

    // 树场景不再挂照片：初始是纯粒子树态；scatter 是点击按钮后的散开态
    this.view = 'tree';
    this.scatterT = 0;
    this.scatter = 0;
    this.scatterDur = 1.7;
    this.readyAt = G.formStart + G.formDur + 0.55;

    // 粒子池
    this.particles = makeParticles(G.particlePool);
    this.colorGroups = COLORS.map(() => []);
    this.bulbs = [];
    this.particles.forEach((p, i) => {
      if (p.color < COLORS.length) this.colorGroups[p.color].push(i);
      if (p.bulb) this.bulbs.push(i);
    });
    // ?fx=low 可手动降低粒子密度（给低端机或自动化测试用；画面逻辑不变）
    this.lowFx = false;
    try { this.lowFx = new URLSearchParams(window.location.search).get('fx') === 'low'; } catch (e) { /* ignore */ }
    this.qualityLevel = this.lowFx ? 0.06 : 1;
    this.baseActive = 60000;
    this.activeCount = 60000;

    // 背景光尘与雪
    this.dust = [];
    this.snow = [];
    this.sparks = [];
    this.skyStars = [];
    this.fireflies = [];
    this.bloomCanvas = null;
    this.bloomCtx = null;
    this.bloomW = 0;
    this.bloomH = 0;

    this._initDust();

    // 事件
    this._bindPointer();

    // 相机缓存初始化
    this._syncCameraCache();
    this.resize(this.w, this.h, 0, 0);

    // 启动循环
    this._loop = this._loop.bind(this);
    this._raf = requestAnimationFrame(this._loop);
  };

  const proto = CH.Scene.prototype;

  // ---------- 初始化辅助 ----------
  proto._initDust = function () {
    this.dust = [];
    const n = 56;
    for (let i = 0; i < n; i++) {
      const big = Math.random() < 0.35;
      this.dust.push({
        x: Math.random(),
        y: Math.random(),
        vx: rand(-0.012, 0.012),
        vy: rand(-0.022, -0.006),
        size: big ? rand(16, 44) : rand(5, 15),
        alpha: big ? rand(0.06, 0.16) : rand(0.16, 0.42),
        color: pickWeighted([0.3, 0.26, 0.18, 0.1, 0.06, 0.06, 0.04]),
        tw: rand(0.5, 1.6),
        phase: Math.random() * TAU
      });
    }
  };

  proto._initSnow = function () {
    this.snow = [];
    const area = this.w * this.h;
    const count = clamp(Math.round(area / 2200), 90, 220);
    const scale = clamp(Math.min(this.w, this.h) / 390, 0.8, 1.6);
    for (let i = 0; i < count; i++) {
      const near = Math.random() < 0.26;
      this.snow.push({
        x: Math.random() * (this.w + 40) - 20,
        y: Math.random() * (this.h + 20) - 10,
        r: (near ? rand(1.6, 3.0) : rand(0.55, 1.5)) * scale,
        vy: near ? rand(30, 58) : rand(11, 26),
        vx: rand(-3.5, 3.5),
        drift: rand(2, 9),
        phase: Math.random() * TAU,
        alpha: near ? rand(0.5, 0.82) : rand(0.2, 0.48),
        near
      });
    }
  };

  // 背景星星（屏幕空间，闪烁）
  proto._initSky = function () {
    this.skyStars = [];
    const area = this.w * this.h;
    const count = clamp(Math.round(area / 5200), 24, 80);
    for (let i = 0; i < count; i++) {
      this.skyStars.push({
        x: Math.random(),
        y: Math.random() * 0.94,
        r: rand(0.45, 1.1),
        alpha: rand(0.15, 0.55),
        color: pickWeighted([0.32, 0.26, 0.17, 0.09, 0.05, 0.06, 0.05]),
        speed: rand(0.5, 2.0),
        phase: Math.random() * TAU,
        big: Math.random() < 0.012
      });
    }
  };

  // 绕树飞舞的光萤（世界空间，受相机旋转影响）
  proto._initFireflies = function () {
    this.fireflies = [];
    const count = this.w < 380 ? 28 : 40;
    for (let i = 0; i < count; i++) {
      this.fireflies.push({
        angle: Math.random() * TAU,
        radius: rand(G.baseR * 0.95, G.baseR * 1.3),
        baseY: rand(-1.12, 1.3),
        bob: rand(0.03, 0.18),
        bobSpeed: rand(0.5, 1.2),
        phase: Math.random() * TAU,
        speed: rand(0.07, 0.26) * (Math.random() < 0.5 ? -1 : 1),
        size: rand(0.022, 0.055),
        color: pickWeighted([0.38, 0.26, 0.17, 0.09, 0.04, 0.03, 0.03])
      });
    }
  };

  // 四分之一分辨率的辉光缓冲，用来叠出灯泡的 bloom 光晕
  proto._initBloom = function () {
    if (!this.bloomCanvas) this.bloomCanvas = document.createElement('canvas');
    const bw = Math.max(48, Math.ceil(this.w / 4));
    const bh = Math.max(48, Math.ceil(this.h / 4));
    if (this.bloomCanvas.width !== bw) this.bloomCanvas.width = bw;
    if (this.bloomCanvas.height !== bh) this.bloomCanvas.height = bh;
    this.bloomW = bw;
    this.bloomH = bh;
    this.bloomCtx = this.bloomCanvas.getContext('2d');
  };

  // ---------------- WebGL 粒子树 ----------------
  proto._chooseGLCount = function () {
    if (this.lowFx) return 30000;
    const area = this.w * this.h;
    if (area > 520000) return 260000;
    if (area > 360000) return 200000;
    if (this.w < 360) return 150000;
    return 180000;
  };

  proto._initWebGL = function () {
    this.glInitTried = true;
    const canvas = document.getElementById('glfx');
    if (!canvas) return;
    let gl = null;
    try {
      gl = canvas.getContext('webgl', {
        alpha: true, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false, powerPreference: 'high-performance'
      }) || canvas.getContext('experimental-webgl', {
        alpha: true, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false
      });
    } catch (e) { gl = null; }
    if (!gl) return;

    const vsSrc = [
      'attribute vec3 aTarget;',
      'attribute vec3 aStart;',
      'attribute vec3 aEnd;',
      'attribute vec3 aSwirl;',
      'attribute vec4 aColor;',
      'attribute vec4 aData;',
      'uniform vec3 uCamTarget;',
      'uniform float uYaw;',
      'uniform float uPitch;',
      'uniform float uDist;',
      'uniform float uZoom;',
      'uniform float uFocal;',
      'uniform float uCx;',
      'uniform float uCy;',
      'uniform float uW;',
      'uniform float uH;',
      'uniform float uDpr;',
      'uniform float uTime;',
      'uniform float uTb;',
      'uniform float uEf;',
      'uniform float uMode;',
      'uniform float uPassScale;',
      'uniform float uPassAlpha;',
      'uniform float uMaxPoint;',
      'varying vec3 vColor;',
      'varying float vAlpha;',
      'void main() {',
      '  vec3 pos;',
      '  if (uMode < 1.5) {',
      '    float eb = 1.0 - (1.0 - uTb) * (1.0 - uTb);',
      '    pos = mix(aStart, aEnd, eb);',
      '  } else if (uMode < 2.5) {',
      '    float sw = sin(3.14159265 * uEf);',
      '    pos = mix(aEnd, aTarget, uEf) + aSwirl * sw;',
      '  } else {',
      '    pos = aTarget;',
      '  }',
      '  vec3 p = pos - uCamTarget;',
      '  float cy = cos(uYaw);',
      '  float sy = sin(uYaw);',
      '  float cp = cos(uPitch);',
      '  float sp = sin(uPitch);',
      '  float x1 = p.x * cy - p.z * sy;',
      '  float z1 = p.x * sy + p.z * cy;',
      '  float y1 = p.y * cp - z1 * sp;',
      '  float z2 = p.y * sp + z1 * cp;',
      '  float zc = uDist - z2;',
      '  if (zc < 0.3) {',
      '    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);',
      '    gl_PointSize = 0.0;',
      '    vColor = vec3(0.0);',
      '    vAlpha = 0.0;',
      '    return;',
      '  }',
      '  float unit = uFocal * uZoom / zc;',
      '  float sx = uCx + x1 * unit;',
      '  float sy2 = uCy - y1 * unit;',
      '  gl_Position = vec4(sx / uW * 2.0 - 1.0, 1.0 - sy2 / uH * 2.0, 0.0, 1.0);',
      '  float depthT = clamp((z2 + 1.05) / 2.1, 0.0, 1.0);',
      '  float depthMul = mix(0.92, 1.0, depthT);',
      '  float hT = clamp((aTarget.y + 1.32) / 2.64, 0.0, 1.0);',
      '  float endBoost = 1.0 + 0.18 * pow(abs(hT - 0.5) * 2.0, 2.0);',
      '  float tw = clamp(0.82 + 0.3 * sin(uTime * aData.z + aData.y), 0.5, 1.15);',
      '  float sizeCss = max(aData.x * unit * 2.0 * (0.86 + 0.16 * tw), 1.25);',
      '  gl_PointSize = min(sizeCss * uDpr * uPassScale, uMaxPoint);',
      '  vColor = aColor.rgb * (0.62 + 0.38 * tw) * endBoost;',
      '  vAlpha = depthMul * tw * uPassAlpha * endBoost;',
      '}'
    ].join('\n');

    const fsSrc = [
      'precision mediump float;',
      'varying vec3 vColor;',
      'varying float vAlpha;',
      'void main() {',
      '  vec2 p = gl_PointCoord * 2.0 - 1.0;',
      '  float d2 = dot(p, p);',
      '  if (d2 > 1.0) discard;',
      '  float a = exp(-d2 * 3.4) - 0.033;',
      '  if (a <= 0.0) discard;',
      '  float alpha = a * vAlpha;',
      '  gl_FragColor = vec4(vColor * alpha, alpha);',
      '}'
    ].join('\n');

    const compile = (type, src) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    if (!vs) return;
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!fs) { gl.deleteShader(vs); return; }
    const program = gl.createProgram();
    if (!program) { gl.deleteShader(vs); gl.deleteShader(fs); return; }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const count = this._chooseGLCount();
    const data = makeGLParticles(count);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);

    const loc = {};
    ['uCamTarget', 'uYaw', 'uPitch', 'uDist', 'uZoom', 'uFocal', 'uCx', 'uCy',
      'uW', 'uH', 'uDpr', 'uTime', 'uTb', 'uEf', 'uMode', 'uPassScale', 'uPassAlpha', 'uMaxPoint'
    ].forEach((name) => { loc[name] = gl.getUniformLocation(program, name); });
    const attr = {};
    ['aTarget', 'aStart', 'aEnd', 'aSwirl', 'aColor', 'aData'].forEach((name) => {
      attr[name] = gl.getAttribLocation(program, name);
    });
    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
    const maxPoint = range && range[1] ? range[1] : 64;

    this.webgl = { canvas, gl, program, buffer, loc, attr, stride: 80, maxPoint };
    this.glBaseCount = count;
    this.glPoolCount = count;
    this.glDrawCount = 0;
    this._resizeGL();
  };

  proto._resizeGL = function () {
    if (!this.webgl) return;
    const { canvas, gl } = this.webgl;
    canvas.width = Math.round(this.w * this.dpr);
    canvas.height = Math.round(this.h * this.dpr);
    canvas.style.width = this.w + 'px';
    canvas.style.height = this.h + 'px';
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  proto._renderWebGL = function () {
    if (!this.glInitTried) this._initWebGL();
    if (!this.webgl) return;
    const wgl = this.webgl;
    const gl = wgl.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.phase !== 'burst' && this.phase !== 'ready') {
      this.glDrawCount = 0;
      return;
    }

    let mode = 3, tb = 1, ef = 1;
    if (this.phase === 'burst') {
      const local = this.phaseT;
      tb = clamp(local / G.burstDur, 0, 1);
      if (local < G.formStart) {
        mode = 1;
        ef = 0;
      } else {
        ef = easeInOutCubic(clamp((local - G.formStart) / G.formDur, 0, 1));
        mode = ef >= 0.999 ? 3 : 2;
      }
    }

    let count = this.lowFx ? this.glBaseCount : Math.round(this.glBaseCount * this.qualityLevel);
    count = Math.max(1200, Math.min(this.glPoolCount, count));
    this.glDrawCount = count;

    const { program, buffer, loc, attr, stride, maxPoint } = wgl;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    const enable = (l, size, off) => {
      if (l < 0) return;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, off);
    };
    enable(attr.aTarget, 3, 0);
    enable(attr.aStart, 3, 12);
    enable(attr.aEnd, 3, 24);
    enable(attr.aSwirl, 3, 36);
    enable(attr.aColor, 4, 48);
    enable(attr.aData, 4, 64);
    gl.uniform3f(loc.uCamTarget, this.cam.tx, this.cam.ty, this.cam.tz);
    gl.uniform1f(loc.uYaw, this.yaw);
    gl.uniform1f(loc.uPitch, G.pitch);
    gl.uniform1f(loc.uDist, G.dist);
    gl.uniform1f(loc.uZoom, this.cam.zoom);
    gl.uniform1f(loc.uFocal, this.focal);
    gl.uniform1f(loc.uCx, this.cx);
    gl.uniform1f(loc.uCy, this.cy);
    gl.uniform1f(loc.uW, this.w);
    gl.uniform1f(loc.uH, this.h);
    gl.uniform1f(loc.uDpr, this.dpr);
    gl.uniform1f(loc.uTime, this.time);
    gl.uniform1f(loc.uTb, tb);
    gl.uniform1f(loc.uEf, ef);
    gl.uniform1f(loc.uMode, mode);
    gl.uniform1f(loc.uMaxPoint, maxPoint);

    // 第一遍：放大、低亮度的柔光；第二遍：清晰的粒子核心
    // 粒子数越多叠加越亮，所以 WebGL 满密度时用较低的 alpha 防止整棵树发白
    const glowAlpha = this.lowFx ? 0.16 : 0.045;
    const coreAlpha = this.lowFx ? 0.75 : 0.2;
    gl.uniform1f(loc.uPassScale, 3.4);
    gl.uniform1f(loc.uPassAlpha, glowAlpha);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.uniform1f(loc.uPassScale, 1.0);
    gl.uniform1f(loc.uPassAlpha, coreAlpha);
    gl.drawArrays(gl.POINTS, 0, count);
  };

  proto._chooseBaseActive = function () {
    const area = this.w * this.h;
    let base;
    if (area > 520000) base = 76000;
    else if (area > 360000) base = 66000;
    else base = 60000;
    if (this.w < 360) base = 48000;
    if (navigator.deviceMemory && navigator.deviceMemory <= 4) base *= 0.8;
    return Math.min(G.particlePool, Math.round(base));
  };

  proto._applyActiveCount = function () {
    this.activeCount = Math.max(1800, Math.min(G.particlePool, Math.round(this.baseActive * this.qualityLevel)));
  };

  // ---------- 尺寸与适配 ----------
  proto.resize = function (w, h, safeTop, safeBottom) {
    w = Math.max(240, Math.round(w || window.innerWidth || 390));
    h = Math.max(320, Math.round(h || window.innerHeight || 844));
    this.w = w;
    this.h = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 顶部给标题留位置，底部给提示留位置；再叠加系统安全区
    // 顶部留给手写标题，底部留给「展开回忆/回到圣诞树」按钮
    this.topPad = (safeTop || 0) + clamp(h * 0.064, 46, 64);
    this.bottomPad = (safeBottom || 0) + 96;
    this.sidePad = Math.max(10, Math.min(w * 0.04, 24));

    this._computeFit();
    this._syncCameraCache();

    this._initSnow();
    this._initSky();
    this._initBloom();
    if (this.webgl) this._resizeGL();
    if (this.gl2) this.gl2.resize(this.w, this.h, this.dpr);
    this.baseActive = this._chooseBaseActive();
    this._applyActiveCount();

    this._perfT = 0;
    this._perfN = 0;

    if (this.phase === 'idle' || this.phase === 'opening') this._positionBox();
  };

  proto._computeFit = function () {
    const D = G.dist;
    const cp = Math.cos(G.pitch);
    const sp = Math.sin(G.pitch);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const add = (x0, x1, y0, y1) => {
      if (x0 < minX) minX = x0;
      if (x1 > maxX) maxX = x1;
      if (y0 < minY) minY = y0;
      if (y1 > maxY) maxY = y1;
    };
    const raw = (x, y, z, yaw) => {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const x1 = x * cy - z * sy;
      const z1 = x * sy + z * cy;
      const y1 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp;
      const zc = D - z2;
      return { nx: x1 / zc, ny: y1 / zc, u: 1 / zc, z2 };
    };

    const YAW_SAMPLES = 40;
    for (let a = 0; a < YAW_SAMPLES; a++) {
      const yaw = (a / YAW_SAMPLES) * TAU;

      // 主线全段
      for (let k = 0; k <= 32; k++) {
        const p = linePoint(k / 32);
        const q = raw(p.x, p.y, p.z, yaw);
        const pad = 0.036 * q.u;
        add(q.nx - pad, q.nx + pad, q.ny - pad, q.ny + pad);
      }

      // 分层树冠的最外轮廓（粒子会填到 treeRadius）
      for (let k = 0; k <= 24; k++) {
        const t = k / 24;
        const y = lerp(G.bottomY, G.topY, t);
        const r = treeRadius(t) * 1.10 + 0.045;
        for (let a = 0; a < 4; a++) {
          const ang = (a * Math.PI) / 2;
          const q = raw(Math.cos(ang) * r, y, Math.sin(ang) * r, yaw);
          add(q.nx, q.nx, q.ny, q.ny);
        }
      }

      // 树顶星星
      const qs = raw(0, G.starY, 0, yaw);
      const ps = 0.28 * qs.u;
      add(qs.nx - ps, qs.nx + ps, qs.ny - ps, qs.ny + ps);

    }
    // 线在底部的端点
    const qb = raw(0, G.bottomY, 0, 0);

    const availW = this.w - this.sidePad * 2;
    const availH = this.h - this.topPad - this.bottomPad;
    const rangeX = maxX - minX;
    const rangeY = maxY - minY;
    const focal = Math.min(availW / rangeX, availH / rangeY) * 0.985;
    const contentW = rangeX * focal;
    const contentH = rangeY * focal;
    const left = this.sidePad + (availW - contentW) / 2;
    const top = this.topPad + (availH - contentH) / 2;

    this.focal = focal;
    this.cx = left - minX * focal;
    this.cy = top + maxY * focal;
    this.fit = { minX, maxX, minY, maxY, focal, availW, availH };
  };

  proto._syncCameraCache = function () {
    this._cosYaw = Math.cos(this.yaw);
    this._sinYaw = Math.sin(this.yaw);
    this._cosPitch = Math.cos(G.pitch);
    this._sinPitch = Math.sin(G.pitch);
    this._focalZoom = this.focal * this.cam.zoom;
  };

  // 世界坐标 → 屏幕坐标（使用当前相机状态）
  proto.project = function (x, y, z) {
    x -= this.cam.tx; y -= this.cam.ty; z -= this.cam.tz;
    const cy = this._cosYaw, sy = this._sinYaw, cp = this._cosPitch, sp = this._sinPitch;
    const x1 = x * cy - z * sy;
    const z1 = x * sy + z * cy;
    const y1 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    const zc = G.dist - z2;
    const unit = this._focalZoom / zc;
    return { x: this.cx + x1 * unit, y: this.cy - y1 * unit, unit, z: z2, zc };
  };

  // 主螺旋第一笔的屏幕起点与初始方向（供火漆信封的星尘光流对齐）
  proto.getLineIntroAnchor = function () {
    const p0 = linePoint(0);
    const p1 = linePoint(0.02);
    const a = this.project(p0.x, p0.y, p0.z);
    const b = this.project(p1.x, p1.y, p1.z);
    return { x: a.x, y: a.y, dx: b.x - a.x, dy: b.y - a.y };
  };

  // ---------- 状态切换 ----------
  proto.setSuspended = function (flag) {
    this.suspended = !!flag;
    this._last = 0;
  };

  // 圣诞树主场景内的视图状态机：tree（纯粒子树） ↔ scatter（粒子打散 + 环形相册）
  proto.setView = function (view) {
    if (this.phase !== 'ready') return false;
    if (view !== 'tree' && view !== 'scatter') return false;
    if (this.view === view) return false;
    this.view = view;
    if (view === 'scatter') {
      this.dragging = false;
      this.yawVel = 0;
    }
    this.lastInteract = this.time;
    return true;
  };

  proto._setPhase = function (name) {
    this.phase = name;
    this.phaseT = 0;
    // 树开始画线时，通知开场层彻底销毁（信封不残留、不与第一笔重叠）
    if (name === 'line' && typeof this.opts.onLineStart === 'function') {
      try { this.opts.onLineStart(); } catch (e) { /* ignore */ }
    }
    if (name === 'ready') {
      this.yawUser = 0;
      this.yawVel = 0;
      this.autoYaw = 0;
      this.autoBlend = 0;
      this.dragging = false;
      this.lastInteract = this.time + 0.8;
      this._perfT = 0;
      this._perfN = 0;
      this.view = 'tree';
      this.scatterT = 0;
      this.scatter = 0;
      this.canvas.style.cursor = 'grab';
      if (!this._readyFired) {
        this._readyFired = true;
        if (typeof this.opts.onReady === 'function') this.opts.onReady();
      }
    }
  };

  proto.unlock = function () {
    if (this.phase !== 'gate') return;
    this.yaw = 0;
    this.cam.tx = 0; this.cam.ty = 0; this.cam.tz = 0; this.cam.zoom = 1;
    this._syncCameraCache();
    this._setPhase('idle');
    this._positionBox();
  };

  proto.openBox = function () {
    if (this.phase !== 'idle') return;
    this._setPhase('opening');
  };

  proto.setInteractiveLock = function (locked) {
    this.viewerLocked = !!locked;
    if (locked) {
      this.dragging = false;
      this.yawVel = 0;
    } else {
      this.lastInteract = this.time;
    }
  };

  proto._positionBox = function () {
    if (!this.boxWrap || !this.boxWrap.isConnected) return;
    const q = this.project(0, G.bottomY + 0.37, 0);
    this.boxWrap.style.transform = 'translate3d(' + q.x.toFixed(1) + 'px,' + q.y.toFixed(1) + 'px,0)';
  };

  proto._spawnBoxSparks = function () {
    const q = this.project(0, G.bottomY + 0.30, 0);
    const count = 54;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = rand(60, 240);
      this.sparks.push({
        x: q.x + rand(-10, 10),
        y: q.y + rand(-16, 6),
        vx: Math.cos(a) * sp * 0.7,
        vy: Math.sin(a) * sp * 0.55 - rand(40, 130),
        g: 260,
        age: 0,
        life: rand(0.55, 1.15),
        size: rand(6, 18),
        color: pickWeighted([0.3, 0.24, 0.18, 0.12, 0.07, 0.05, 0.04]),
        spin: rand(-2, 2)
      });
    }
  };

  // ---------- 指针交互 ----------
  proto._bindPointer = function () {
    const canvas = this.canvas;
    let drag = null;

    canvas.addEventListener('pointerdown', (e) => {
      if (this.phase !== 'ready' || this.viewerLocked || this.view !== 'tree') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag = { id: e.pointerId, lastX: e.clientX, lastT: performance.now(), moved: 0 };
      this.dragging = true;
      this.yawVel = 0;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      canvas.style.cursor = 'grabbing';
      if (e.cancelable) e.preventDefault();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const now = performance.now();
      const dx = e.clientX - drag.lastX;
      const dts = Math.max(0.008, (now - drag.lastT) / 1000);
      if (dx !== 0) {
        const dYaw = -dx * 0.0062; // 拖动方向跟手
        this.yawUser += dYaw;
        this.yawVel = clamp(dYaw / dts, -2.6, 2.6);
        this.lastInteract = this.time;
        drag.moved += Math.abs(dx);
      }
      drag.lastX = e.clientX;
      drag.lastT = now;
    });

    const endDrag = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      if (performance.now() - drag.lastT > 90) this.yawVel = 0;
      drag = null;
      this.dragging = false;
      this.lastInteract = this.time;
      canvas.style.cursor = this.phase === 'ready' && !this.viewerLocked ? 'grab' : '';
      try { if (e) canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    canvas.addEventListener('wheel', (e) => {
      if (this.phase !== 'ready' || this.viewerLocked || this.view !== 'tree') return;
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.yawUser -= d * 0.0011;
      this.lastInteract = this.time;
    }, { passive: false });
  };

  // ---------- 音乐不在这里；下面只处理画面 ----------
  proto._loop = function (now) {
    if (!this._last) this._last = now;
    let dt = (now - this._last) / 1000;
    this._last = now;
    if (this.suspended) {
      this._raf = requestAnimationFrame(this._loop);
      return;
    }
    if (document.hidden) dt = 0.016;
    dt = clamp(dt, 0.001, 0.05);
    this.time += dt;
    this._update(dt);
    this._render(dt, now);
    this._raf = requestAnimationFrame(this._loop);
  };

  proto._update = function (dt) {
    const phase = this.phase;
    if (phase !== 'gate') this.phaseT += dt;

    if (phase === 'opening') {
      if (this.phaseT >= G.openDur) {
        this._setPhase('line');
      }
    } else if (phase === 'line') {
      const raw = clamp(this.phaseT / G.lineDur, 0, 1);
      const e = easeInOutSine(raw);
      this.lineProgress = e;
      this.strokeMain = easeInOutSine(clamp(raw / 0.78, 0, 1));
      this.strokeSecond = easeInOutSine(clamp((raw - 0.05) / 0.73, 0, 1));
      this.strokeStar = easeInOutSine(clamp((raw - 0.72) / 0.28, 0, 1));

      // 完整视角的运镜：轻轻绕树转一个小弧线 + 轻微推近，首尾都回到全景
      const camArc = Math.sin(Math.PI * e);
      this.cam.tx = 0;
      this.cam.ty = -0.045 * camArc;
      this.cam.tz = 0;
      this.cam.zoom = 1 + 0.028 * camArc;
      this.yaw = 0.26 * camArc;

      if (this.phaseT >= G.lineDur) {
        this.lineProgress = 1;
        this.strokeMain = 1;
        this.strokeSecond = 1;
        this.strokeStar = 1;
        this._setPhase('burst');
      }
    } else if (phase === 'burst') {
      // 爆开时镜头向后拉一点、反向绕行，让整棵树的爆开都留在画面里
      const sb = easeInOutSine(clamp(this.phaseT / (G.settleDur + 0.35), 0, 1));
      const camArc = Math.sin(Math.PI * sb);
      this.cam.tx = 0;
      this.cam.ty = 0.035 * camArc;
      this.cam.tz = 0;
      this.cam.zoom = 1 - 0.09 * camArc;
      this.yaw = -0.22 * camArc;
      this.lineProgress = 1;
      this.strokeMain = 1;
      this.strokeSecond = 1;
      this.strokeStar = 1;

      if (this.phaseT >= this.readyAt) {
        this._setPhase('ready');
      }
    } else if (phase === 'ready') {
      // 惯性
      this.yawUser += this.yawVel * dt;
      this.yawVel *= Math.exp(-dt * 2.7);
      if (Math.abs(this.yawVel) < 0.002) this.yawVel = 0;

      // tree ↔ scatter 视图状态机：平滑过渡 0..1
      const targetScatter = this.view === 'scatter' ? 1 : 0;
      if (this.scatterT !== targetScatter) {
        const dir = targetScatter > this.scatterT ? 1 : -1;
        this.scatterT = clamp(this.scatterT + dir * (dt / this.scatterDur), 0, 1);
      }
      this.scatter = this.scatterT;
      const sv = this.scatterT * this.scatterT * (3 - 2 * this.scatterT);

      // 自动旋转（拖动/看大图/刚停下时暂停）
      const idleFor = this.time - this.lastInteract;
      const wantAuto = this.view === 'tree' && !this.dragging && !this.viewerLocked && idleFor > G.autoResumeDelay ? 1 : 0;
      this.autoBlend += (wantAuto - this.autoBlend) * Math.min(1, dt * 1.5);
      this.autoYaw += G.autoSpeed * this.autoBlend * dt;
      this.yaw = this.autoYaw + this.yawUser;

      this.cam.tx = 0; this.cam.ty = 0.01 * sv; this.cam.tz = 0; this.cam.zoom = 1 - 0.10 * sv;
      this.strokeMain = 1; this.strokeSecond = 1; this.strokeStar = 1;

      // 帧率监测与自动降级
      if (!this.viewerLocked) {
        this._perfT += dt;
        this._perfN++;
        if (this._perfT >= 2.4) {
          this.fps = this._perfN / this._perfT;
          this._perfT = 0;
          this._perfN = 0;
          if (this.fps < 42 && this.qualityLevel > 0.24) {
            this.qualityLevel = Math.max(0.2, this.qualityLevel * 0.82);
            this._applyActiveCount();
          }
        }
      }
    } else {
      // gate / idle / opening：静态正面视角
      this.yaw = 0;
      this.cam.tx = 0; this.cam.ty = 0; this.cam.tz = 0;
      if (phase === 'opening') {
        const k = clamp(this.phaseT / G.openDur, 0, 1);
        const e = k * k * (3 - 2 * k);
        this.cam.zoom = 1.045 - 0.045 * e; // 拆信时轻微后拉
      } else {
        this.cam.zoom = 1;
      }
      this.lineProgress = 0;
      this.strokeMain = 0; this.strokeSecond = 0; this.strokeStar = 0;
    }

    this._syncCameraCache();
  };

  // ---------- 绘制辅助 ----------
  proto._updateSnow = function (dt) {
    const t = this.time;
    for (let i = 0; i < this.snow.length; i++) {
      const s = this.snow[i];
      s.y += s.vy * dt;
      s.x += (s.vx + Math.sin(t * 0.8 + s.phase) * s.drift) * dt;
      if (s.y > this.h + 14) { s.y = -14; s.x = Math.random() * (this.w + 40) - 20; }
      if (s.x < -24) s.x = this.w + 20;
      else if (s.x > this.w + 24) s.x = -20;
    }
  };

  proto._drawSnow = function (ctx, near) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < this.snow.length; i++) {
      const s = this.snow[i];
      if (s.near !== near) continue;
      if (near) {
        // 近处的雪：一圈柔光 + 一个小白芯
        const size = s.r * 5.2;
        ctx.globalAlpha = s.alpha * 0.72;
        ctx.drawImage(this.sprites[0], s.x - size / 2, s.y - size / 2, size, size);
        ctx.globalAlpha = s.alpha;
        ctx.fillStyle = '#fff2f8';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 0.62, 0, TAU);
        ctx.fill();
      } else {
        // 远处的雪：小而清楚的雪点
        ctx.globalAlpha = s.alpha;
        ctx.fillStyle = '#ffeaf4';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  // 背景星空
  proto._drawSky = function (ctx) {
    const t = this.time;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.skyStars.length; i++) {
      const s = this.skyStars[i];
      const tw = 0.55 + 0.45 * Math.sin(t * s.speed + s.phase);
      const a = s.alpha * tw;
      const x = s.x * this.w;
      const y = s.y * this.h;
      if (s.big) {
        const gs = s.r * 13;
        ctx.globalAlpha = a * 0.85;
        ctx.drawImage(this.sprites[s.color], x - gs / 2, y - gs / 2, gs, gs);
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = COLORS[s.color];
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(x - gs * 0.42, y); ctx.lineTo(x + gs * 0.42, y);
        ctx.moveTo(x, y - gs * 0.42); ctx.lineTo(x, y + gs * 0.42);
        ctx.stroke();
      } else {
        ctx.globalAlpha = a;
        ctx.fillStyle = COLORS[s.color];
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  // 绕树光萤
  proto._drawFireflies = function (ctx, dt) {
    if (this.phase !== 'burst' && this.phase !== 'ready') return;
    const alphaMul = this.phase === 'burst' ? clamp((this.phaseT - 0.65) / 0.8, 0, 1) : 1;
    if (alphaMul <= 0) return;
    const t = this.time;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.fireflies.length; i++) {
      const f = this.fireflies[i];
      f.angle += f.speed * dt;
      const y = f.baseY + Math.sin(t * f.bobSpeed + f.phase) * f.bob;
      const x = Math.cos(f.angle) * f.radius;
      const z = Math.sin(f.angle) * f.radius;
      const q = this.project(x, y, z);
      const size = clamp(f.size * q.unit * 2.4, 6, 30);
      const tw = 0.45 + 0.55 * Math.sin(t * 1.7 + f.phase * 2.3);
      ctx.globalAlpha = alphaMul * (0.26 + 0.42 * tw);
      ctx.drawImage(this.sprites[f.color], q.x - size / 2, q.y - size / 2, size, size);
    }
    ctx.restore();
  };

  proto._drawDustAndUpdate = function (ctx, dt) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const t = this.time;
    const scale = clamp(Math.min(this.w, this.h) / 390, 0.85, 1.7);
    for (let i = 0; i < this.dust.length; i++) {
      const d = this.dust[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y < -0.08) { d.y = 1.06; d.x = Math.random(); }
      if (d.x < -0.06) d.x = 1.04;
      else if (d.x > 1.06) d.x = -0.04;
      const s = d.size * scale;
      const a = d.alpha * (0.6 + 0.4 * Math.sin(t * d.tw + d.phase));
      ctx.globalAlpha = a;
      const x = d.x * this.w - s / 2;
      const y = d.y * this.h - s / 2;
      ctx.drawImage(this.sprites[d.color], x, y, s, s);
    }
    ctx.restore();
  };

  proto._drawSparks = function (ctx, dt) {
    if (!this.sparks.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const alive = [];
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life) continue;
      s.vy += s.g * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.exp(-dt * 1.8);
      const k = 1 - s.age / s.life;
      ctx.globalAlpha = Math.pow(k, 1.2) * 0.95;
      const size = s.size * (0.7 + 0.6 * k);
      ctx.drawImage(this.sprites[s.color], s.x - size / 2, s.y - size / 2, size, size);
      alive.push(s);
    }
    this.sparks = alive;
    ctx.restore();
  };

  proto._drawLine = function (ctx) {
    const phase = this.phase;
    if (phase !== 'line' && phase !== 'burst' && phase !== 'ready') return;
    if (phase === 'line' && this.lineProgress <= 0.0005) return;

    const mainE = phase === 'line' ? this.strokeMain : 1;
    const secondE = phase === 'line' ? this.strokeSecond : 1;
    let mainAlpha = 1;
    if (phase === 'burst') mainAlpha = lerp(1, 0.16, clamp(this.phaseT / 0.7, 0, 1));
    else if (phase === 'ready') mainAlpha = 0.16;
    const secondAlpha = phase === 'line'
      ? 1
      : (phase === 'burst' ? lerp(1, 0.08, clamp(this.phaseT / 0.7, 0, 1)) : 0.08);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 第一笔：主螺旋
    if (mainE > 0.0005) {
      const N = Math.max(2, Math.ceil(240 * mainE));
      const path = new Path2D();
      for (let k = 0; k <= N; k++) {
        const p = linePoint((k / N) * mainE);
        const q = this.project(p.x, p.y, p.z);
        if (k === 0) path.moveTo(q.x, q.y);
        else path.lineTo(q.x, q.y);
      }
      ctx.strokeStyle = 'rgba(255,95,160,' + (0.10 * mainAlpha).toFixed(3) + ')';
      ctx.lineWidth = 6.5;
      ctx.stroke(path);
      ctx.strokeStyle = 'rgba(255,170,206,' + (0.42 * mainAlpha).toFixed(3) + ')';
      ctx.lineWidth = 1.9;
      ctx.stroke(path);
      ctx.strokeStyle = 'rgba(255,214,232,' + (0.75 * mainAlpha).toFixed(3) + ')';
      ctx.lineWidth = 0.8;
      ctx.stroke(path);
    }

    // 第二笔：内圈细螺旋
    if (secondE > 0.0005) {
      const N = Math.max(2, Math.ceil(220 * secondE));
      const path2 = new Path2D();
      for (let k = 0; k <= N; k++) {
        const p = linePoint2((k / N) * secondE);
        const q = this.project(p.x, p.y, p.z);
        if (k === 0) path2.moveTo(q.x, q.y);
        else path2.lineTo(q.x, q.y);
      }
      ctx.strokeStyle = 'rgba(255,120,180,' + (0.12 * secondAlpha).toFixed(3) + ')';
      ctx.lineWidth = 5.5;
      ctx.stroke(path2);
      ctx.strokeStyle = 'rgba(255,190,220,' + (0.42 * secondAlpha).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.stroke(path2);
      ctx.strokeStyle = 'rgba(255,236,246,' + (0.75 * secondAlpha).toFixed(3) + ')';
      ctx.lineWidth = 0.6;
      ctx.stroke(path2);
    }

    // 几笔短枝，随主线画过而出现
    const twigAlpha = phase === 'line'
      ? 1
      : (phase === 'burst' ? lerp(1, 0.1, clamp(this.phaseT / 0.7, 0, 1)) : 0.1);
    const twigCount = 12;
    const twigPath = new Path2D();
    let twigAny = false;
    for (let k = 0; k < twigCount; k++) {
      const t = 0.14 + (k / (twigCount - 1)) * 0.72;
      if (mainE < t) continue;
      const p = linePoint(t);
      const e2 = twigPoint(t);
      const q1 = this.project(p.x, p.y, p.z);
      const q2 = this.project(e2.x, e2.y, e2.z);
      twigPath.moveTo(q1.x, q1.y);
      twigPath.lineTo(q2.x, q2.y);
      twigAny = true;
    }
    if (twigAny) {
      ctx.strokeStyle = 'rgba(255,150,200,' + (0.2 * twigAlpha).toFixed(3) + ')';
      ctx.lineWidth = 3.4;
      ctx.stroke(twigPath);
      ctx.strokeStyle = 'rgba(255,214,232,' + (0.7 * twigAlpha).toFixed(3) + ')';
      ctx.lineWidth = 1.1;
      ctx.stroke(twigPath);
    }
    ctx.restore();

    // 成树后，沿主线缓缓流动的星光
    const pulseIn = phase === 'ready'
      ? 1
      : (phase === 'burst' ? clamp((this.phaseT - 1.15) / 0.6, 0, 1) : 0);
    if (pulseIn > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const count = 15;
      const base = this.time * 0.055;
      for (let k = 0; k < count; k++) {
        const tt = ((base + k / count) % 1 + 1) % 1;
        const p = linePoint(tt);
        const q = this.project(p.x, p.y, p.z);
        const tw = 0.55 + 0.45 * Math.sin(this.time * 4 + k * 2.1);
        const size = Math.max(6, q.unit * 0.085 * (0.8 + 0.4 * tw));
        const sprite = k % 3 === 0 ? this.sprites[7] : (k % 3 === 1 ? this.sprites[0] : this.sprites[3]);
        ctx.globalAlpha = pulseIn * (0.25 + 0.4 * tw) * 0.55;
        ctx.drawImage(sprite, q.x - size / 2, q.y - size / 2, size, size);
      }
      ctx.restore();
    }

    // 收尾一笔：在树顶画出一颗五角星（随后点亮成实心星）
    if (!this.gl2 && (phase === 'line' || (phase === 'burst' && this.phaseT < 0.4))) {
      const progress = phase === 'line' ? this.strokeStar : 1;
      if (progress > 0.001) {
        const fade = phase === 'burst' ? 1 - clamp(this.phaseT / 0.4, 0, 1) : 1;
        const qs = this.project(0, G.starY, 0);
        const R = qs.unit * 0.19;
        const pts = [];
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const rr = i % 2 === 0 ? R : R * 0.44;
          pts.push({ x: qs.x + Math.cos(a) * rr, y: qs.y + Math.sin(a) * rr });
        }
        const pos = progress * 10;
        const starPath = new Path2D();
        starPath.moveTo(pts[0].x, pts[0].y);
        let lx = pts[0].x, ly = pts[0].y;
        for (let i = 1; i <= 10; i++) {
          const prev = pts[(i - 1) % 10];
          const nextP = pts[i % 10];
          if (i <= pos) {
            starPath.lineTo(nextP.x, nextP.y);
            lx = nextP.x; ly = nextP.y;
          } else {
            const frac = pos - (i - 1);
            if (frac > 0) {
              lx = prev.x + (nextP.x - prev.x) * frac;
              ly = prev.y + (nextP.y - prev.y) * frac;
              starPath.lineTo(lx, ly);
            }
            break;
          }
        }
        if (progress >= 0.999) starPath.closePath();

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,140,190,' + (0.22 * fade).toFixed(3) + ')';
        ctx.lineWidth = 6;
        ctx.stroke(starPath);
        ctx.strokeStyle = 'rgba(255,214,234,' + (0.78 * fade).toFixed(3) + ')';
        ctx.lineWidth = 1.8;
        ctx.stroke(starPath);
        ctx.strokeStyle = 'rgba(255,243,250,' + (0.92 * fade).toFixed(3) + ')';
        ctx.lineWidth = 0.8;
        ctx.stroke(starPath);
        if (progress < 0.999) {
          const s = qs.unit * 0.2;
          ctx.globalAlpha = 0.9 * fade;
          ctx.drawImage(this.sprites[0], lx - s / 2, ly - s / 2, s, s);
        }
        ctx.restore();
      }
    }

    // 绘制中的线头光点（主线或内圈线还在画时）
    if (phase === 'line') {
      let tipW = null;
      if (mainE < 0.998) tipW = linePoint(mainE);
      else if (secondE < 0.998) tipW = linePoint2(secondE);
      if (tipW) {
        const q = this.project(tipW.x, tipW.y, tipW.z);
        const pulse = 1 + 0.12 * Math.sin(this.time * 11);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const s = q.unit * 0.34 * pulse;
        ctx.globalAlpha = 0.95;
        ctx.drawImage(this.sprites[0], q.x - s / 2, q.y - s / 2, s, s);
        const s2 = q.unit * 0.11 * pulse;
        ctx.globalAlpha = 0.95;
        ctx.drawImage(this.sprites[7], q.x - s2 / 2, q.y - s2 / 2, s2, s2);
        ctx.restore();
      }
    }
  };

  // 树后的柔光与树脚光晕（WebGL 与 Canvas2D 两条路径共用）
  proto._drawTreeAura = function (ctx) {
    if (this.phase !== 'burst' && this.phase !== 'ready') return;
    const local = this.phase === 'burst' ? this.phaseT : 999;
    const tf = clamp((local - G.formStart) / G.formDur, 0, 1);
    const auraIn = this.phase === 'burst' ? clamp((tf - 0.3) / 0.7, 0, 1) : 1;
    if (auraIn <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 树脚的一圈柔光，像灯光落在雪地上
    const qg = this.project(0, G.bottomY - 0.06, 0);
    const gw = qg.unit * 2.5, gh = qg.unit * 0.6;
    ctx.globalAlpha = auraIn * 0.11;
    ctx.drawImage(this.sprites[3], qg.x - gw / 2, qg.y - gh / 2, gw, gh);

    const qa = this.project(0, 0.05, 0);
    const auraSize = qa.unit * 3.5;
    ctx.globalAlpha = auraIn * (0.038 + 0.01 * Math.sin(this.time * 1.25));
    ctx.drawImage(this.sprites[3], qa.x - auraSize / 2, qa.y - auraSize / 2, auraSize, auraSize);
    ctx.restore();
  };

  proto._drawTreeParticles = function (ctx) {
    if (this.phase !== 'burst' && this.phase !== 'ready') return;

    const local = this.phase === 'burst' ? this.phaseT : 999;
    const tb = clamp(local / G.burstDur, 0, 1);
    const eb = easeOutQuad(tb);
    const tf = clamp((local - G.formStart) / G.formDur, 0, 1);
    const ef = easeInOutCubic(tf);
    const sw = Math.sin(Math.PI * ef);
    const idle = tf >= 1;
    const active = this.activeCount;

    // 相机数学内联，避免每颗粒子多次属性查找
    const ctxCamX = this.cam.tx, ctxCamY = this.cam.ty, ctxCamZ = this.cam.tz;
    const cy = this._cosYaw, sy = this._sinYaw, cp = this._cosPitch, sp = this._sinPitch;
    const D = G.dist, focal = this._focalZoom;
    const originX = this.cx, originY = this.cy;
    const time = this.time;
    const TAU_ = TAU;
    const bulbs = this._bulbBuf;
    bulbs.length = 0;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 按颜色 × 前后景深分桶：靠前的粒子更亮更清楚，靠后的略暗，画面更有立体感
    const paths = new Array(COLORS.length * 3);
    for (let i = 0; i < paths.length; i++) paths[i] = null;
    const depthAlphas = [0.3, 0.42, 0.54];

    for (let c = 0; c < COLORS.length; c++) {
      const group = this.colorGroups[c];
      if (!group.length) continue;
      for (let gi = 0; gi < group.length; gi++) {
        const idx = group[gi];
        if (idx >= active) continue;
        const p = this.particles[idx];

        let x, y, z;
        if (tb < 1) {
          x = p.sx + p.dx * p.speed * eb;
          y = p.sy + p.dy * p.speed * eb - 0.12 * tb * tb;
          z = p.sz + p.dz * p.speed * eb;
        } else if (tf < 1) {
          x = p.bex + (p.tx - p.bex) * ef + p.swx * p.swAmp * sw;
          y = p.bey + (p.ty - p.bey) * ef;
          z = p.bez + (p.tz - p.bez) * ef + p.swz * p.swAmp * sw;
        } else {
          x = p.tx;
          y = p.ty;
          z = p.tz;
        }

        // 投影
        const rx = x - ctxCamX, ry = y - ctxCamY, rz = z - ctxCamZ;
        const x1 = rx * cy - rz * sy;
        const z1 = rx * sy + rz * cy;
        const y1 = ry * cp - z1 * sp;
        const z2 = ry * sp + z1 * cp;
        const zc = D - z2;
        if (zc < 0.25) continue;
        const unit = focal / zc;
        const px = originX + x1 * unit;
        const py = originY - y1 * unit;

        const tw = 1 + p.twAmp * Math.sin(time * p.twSpeed + p.phase);
        let r = p.rw * unit * tw;
        if (r < 0.55) r = 0.55;

        const depthT = clamp((z2 + 1.05) / 2.1, 0, 1);
        const bucket = depthT < 0.34 ? 0 : depthT < 0.67 ? 1 : 2;
        const pi = c * 3 + bucket;
        let path = paths[pi];
        if (!path) { path = new Path2D(); paths[pi] = path; }

        if (r < 1.35) {
          // 小颗粒用方点批量填充，粒子数量很大时也能保持流畅
          path.rect(px - r, py - r, r * 2, r * 2);
        } else {
          path.moveTo(px + r, py);
          path.arc(px, py, r, 0, TAU_);
        }

        if (p.bulb) {
          bulbs.push(px, py, unit, p.color, p.rw, tw * (0.7 + 0.3 * depthT));
        }
      }
    }

    for (let c = 0; c < COLORS.length; c++) {
      for (let b = 0; b < 3; b++) {
        const path = paths[c * 3 + b];
        if (!path) continue;
        ctx.globalAlpha = depthAlphas[b];
        ctx.fillStyle = COLORS[c];
        ctx.fill(path);
      }
    }

    ctx.globalAlpha = 1;

    // 低分辨率 bloom：把灯珠再画一份到 1/4 画布上放大叠加，形成真实的光晕
    if (this.bloomCtx && bulbs.length) {
      const bc = this.bloomCtx;
      bc.setTransform(1, 0, 0, 1, 0, 0);
      bc.clearRect(0, 0, this.bloomW, this.bloomH);
      bc.setTransform(this.bloomW / this.w, 0, 0, this.bloomH / this.h, 0, 0);
      bc.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bulbs.length; i += 6) {
        const px = bulbs[i], py = bulbs[i + 1], unit = bulbs[i + 2], color = bulbs[i + 3], rw = bulbs[i + 4], tw = bulbs[i + 5] * 0.5 + 0.5;
        const s = Math.max(8, rw * unit * 6.2) * (0.88 + 0.16 * tw) * 2.6;
        bc.globalAlpha = clamp(0.05 + 0.11 * tw, 0, 0.22);
        bc.drawImage(this.sprites[color], px - s / 2, py - s / 2, s, s);
      }
      bc.globalAlpha = 1;
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.bloomCanvas, 0, 0, this.w, this.h);
      ctx.globalAlpha = 1;
    }

    // 发光灯珠
    for (let i = 0; i < bulbs.length; i += 6) {
      const px = bulbs[i], py = bulbs[i + 1], unit = bulbs[i + 2], color = bulbs[i + 3], rw = bulbs[i + 4], tw = bulbs[i + 5] * 0.5 + 0.5;
      const s = Math.max(8, rw * unit * 6.2) * (0.88 + 0.16 * tw);
      ctx.globalAlpha = clamp(0.12 + 0.18 * tw, 0, 0.32);
      ctx.drawImage(this.sprites[color], px - s / 2, py - s / 2, s, s);
    }

    ctx.restore();
  };

  proto._drawStar = function (ctx) {
    if (this.phase !== 'burst' && this.phase !== 'ready') return;
    const alpha = this.phase === 'burst' ? clamp((this.phaseT - 0.2) / 0.55, 0, 1) : 1;
    if (alpha <= 0) return;
    const q = this.project(0, G.starY, 0);
    const pulse = 0.93 + 0.07 * Math.sin(this.time * 2.2);
    const R = q.unit * 0.17 * pulse;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 星星的大光晕与小光晕
    const bigGlow = R * 8.5;
    ctx.globalAlpha = alpha * 0.3;
    ctx.drawImage(this.sprites[3], q.x - bigGlow / 2, q.y - bigGlow / 2, bigGlow, bigGlow);
    ctx.globalAlpha = alpha;
    const glow = R * 7.2;
    ctx.drawImage(this.sprites[7], q.x - glow / 2, q.y - glow / 2, glow, glow);

    // 缓慢旋转的放射星芒
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.rotate(this.time * 0.22);
    ctx.strokeStyle = 'rgba(255,218,238,' + (0.42 * alpha).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, R * 0.05);
    ctx.lineCap = 'round';
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      const len = R * (k % 2 === 0 ? 2.0 : 1.4) * (0.95 + 0.1 * Math.sin(this.time * 2.6 + k));
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
    // 环绕星星的小光点
    for (let k = 0; k < 5; k++) {
      const a = this.time * 0.65 + (k * TAU) / 5;
      const ox = Math.cos(a) * R * 1.85;
      const oy = Math.sin(a) * R * 1.85;
      const ss = R * (0.5 + 0.22 * Math.sin(this.time * 2 + k));
      ctx.globalAlpha = alpha * (0.5 + 0.35 * Math.sin(this.time * 1.8 + k * 1.7));
      ctx.drawImage(this.sprites[k % 2 === 0 ? 0 : 7], ox - ss / 2, oy - ss / 2, ss, ss);
    }
    ctx.restore();

    ctx.translate(q.x, q.y);
    ctx.rotate(Math.sin(this.time * 0.45) * 0.05);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? R : R * 0.44;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.globalAlpha = alpha * 0.95;
    ctx.fillStyle = '#ffe1ee';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = (i % 2 === 0 ? R : R * 0.44) * 0.52;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#fff5fa';
    ctx.fill();

    // 十字星芒
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = '#ffe6f1';
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-R * 1.75, 0); ctx.lineTo(R * 1.75, 0);
    ctx.moveTo(0, -R * 1.75); ctx.lineTo(0, R * 1.75);
    ctx.stroke();
    ctx.restore();
  };

  proto._ensureGL2 = function () {
    if (this.gl2Tried) return;
    this.gl2Tried = true;
    try {
      if (window.CHRISTMAS && typeof window.CHRISTMAS.createGLRenderer === 'function') {
        this.gl2 = window.CHRISTMAS.createGLRenderer(this.glCanvas, {
          geom: {
            bottomY: G.bottomY, topY: G.topY, baseR: G.baseR, starY: G.starY,
            turns: G.turns, startAngle: G.startAngle,
            tiers: G.tiers, tierTop: G.tierTop, tierSkirt: G.tierSkirt, tierCurve: G.tierCurve,
            pitch: G.pitch, dist: G.dist
          },
          timings: { burstDur: G.burstDur, formStart: G.formStart, formDur: G.formDur },
          lowFx: this.lowFx, width: this.w, height: this.h
        });
        if (this.gl2) this.gl2.resize(this.w, this.h, this.dpr);
      }
    } catch (e) { this.gl2 = null; }
  };

  proto._render = function (dt) {
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    if (!this.gl2Tried) this._ensureGL2();
    ctx.clearRect(0, 0, w, h);
    if (this.gl2) {
      this.gl2.render({
        time: this.time, phase: this.phase, phaseT: this.phaseT, yaw: this.yaw,
        cam: this.cam, focal: this.focal, cx: this.cx, cy: this.cy,
        w: this.w, h: this.h, dpr: this.dpr,
        quality: this.lowFx ? 1 : this.qualityLevel,
        scatter: this.scatterT
      });
    }

    // 干净的夜空只留少量细小星点，其余用飘雪
    this._drawSky(ctx);

    // 雪（先更新位置，近处雪最后画）
    this._updateSnow(dt);

    if (this.phase === 'gate') {
      this._drawSnow(ctx, false);
      this._drawSnow(ctx, true);
      return;
    }

    this._drawSnow(ctx, false);

    if (this.gl2) {
      // WebGL2 渲染器接管了树体/树顶/螺旋雾带/地面光池；2D 只在绘线阶段画开头那几笔
      if (this.phase === 'line') this._drawLine(ctx);
    } else {
      if (this.phase === 'line' || this.phase === 'burst' || this.phase === 'ready') {
        this._drawLine(ctx);
        this._drawTreeAura(ctx);
        this._drawTreeParticles(ctx);
        this._drawStar(ctx);
      }
    }

    this._drawSnow(ctx, true);
    this._drawSparks(ctx, dt);

    if (this.phase === 'idle' || this.phase === 'opening') this._positionBox();
  };

  // 调试 / 自动化测试只读快照
  proto.getSnapshot = function () {
    return {
      phase: this.phase,
      phaseT: +this.phaseT.toFixed(3),
      w: this.w, h: this.h, dpr: this.dpr,
      focal: +this.focal.toFixed(2), cx: +this.cx.toFixed(1), cy: +this.cy.toFixed(1),
      fit: this.fit,
      activeCount: this.activeCount, qualityLevel: this.qualityLevel, fps: +this.fps.toFixed(1),
      renderer: this.gl2 ? 'webgl2' : 'canvas2d',
      glCount: this.gl2 ? this.gl2.info().drawn : 0,
      glPool: this.gl2 ? this.gl2.info().treeCount : 0,
      glInfo: this.gl2 ? this.gl2.info() : null,
      yaw: +this.yaw.toFixed(3),
      lineProgress: +this.lineProgress.toFixed(3),
      readyAt: this.readyAt,
      view: this.view,
      scatterT: +this.scatterT.toFixed(3),
      sounds: this.sparks.length
    };
  };
})();
