/* ============================================================
   WebGL2 星尘圣诞树渲染器
   - HDR 离屏渲染 + 选择性 Bloom + ACES 色调映射
   - 8 层伞状裙摆树体：面积均匀采样 + 枝瓣/羽状噪声 + 外层游离星尘
   - 3D 分形噪声 / 卷曲噪声流场驱动云团与漂移
   - 粒子雾化螺旋光带（外环浅玫瑰/香槟）、粉色粒子爱心树顶、地面光池
   ============================================================ */
(function () {
  'use strict';

  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 0.82;
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function hexLin(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return [srgbToLinear(((n >> 16) & 255) / 255), srgbToLinear(((n >> 8) & 255) / 255), srgbToLinear((n & 255) / 255)];
  }

  // 浅玫瑰 / 藕粉 / 香槟暖白（线性空间）
  const HEX = {
    pale: '#ffd9e8', rose: '#ffc1dc', roseLight: '#ffb3d4', roseDeep: '#f09bc0',
    dusty: '#dfa3bf', dustyDeep: '#c98caa', champagne: '#ffd6ba', warm: '#ffe6d2'
  };

  // ---------- 3D value-noise + FBM + curl（预计算流场） ----------
  function createNoiseField() {
    const perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    let seed = 20261225;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    function vnoise(x, y, z) {
      const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255, zi = Math.floor(z) & 255;
      const xf = x - Math.floor(x), yf = y - Math.floor(y), zf = z - Math.floor(z);
      const u = fade(xf), v = fade(yf), w = fade(zf);
      const A = perm[xi] + yi, AA = perm[A & 255] + zi, AB = perm[(A + 1) & 255] + zi;
      const B = perm[(xi + 1) & 255] + yi, BA = perm[B & 255] + zi, BB = perm[(B + 1) & 255] + zi;
      const h = (i) => perm[i & 511] / 255;
      const x1 = h(AA) + (h(BA) - h(AA)) * u;
      const x2 = h(AB) + (h(BB) - h(AB)) * u;
      const y1 = x1 + (x2 - x1) * v;
      const x3 = h((AA + 1) & 511) + (h((BA + 1) & 511) - h((AA + 1) & 511)) * u;
      const x4 = h((AB + 1) & 511) + (h((BB + 1) & 511) - h((AB + 1) & 511)) * u;
      const y2 = x3 + (x4 - x3) * v;
      return y1 + (y2 - y1) * w;
    }
    function fbm(x, y, z) {
      let a = 0.55, f = 1, sum = 0, norm = 0;
      for (let o = 0; o < 3; o++) {
        sum += a * vnoise(x * f, y * f, z * f);
        norm += a; a *= 0.5; f *= 2.03;
      }
      return sum / norm;
    }
    function curl(x, y, z, out) {
      const e = 0.08, s = 2.2;
      const x1 = (fbm((x + e) * s, y * s, z * s) - fbm((x - e) * s, y * s, z * s)) / (2 * e);
      const y1 = (fbm(x * s, (y + e) * s, z * s) - fbm(x * s, (y - e) * s, z * s)) / (2 * e);
      const z1 = (fbm(x * s, y * s, (z + e) * s) - fbm(x * s, y * s, (z - e) * s)) / (2 * e);
      out[0] = x1; out[1] = y1; out[2] = z1;
    }

    // 预计算网格
    const minX = -1.5, maxX = 1.5, minY = -1.5, maxY = 1.7, minZ = -1.5, maxZ = 1.5;
    const nx = 22, ny = 26, nz = 22;
    const den = new Float32Array(nx * ny * nz);
    const flow = new Float32Array(nx * ny * nz * 3);
    const tmp = [0, 0, 0];
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < ny; iy++) {
        for (let ix = 0; ix < nx; ix++) {
          const x = minX + (maxX - minX) * ix / (nx - 1);
          const y = minY + (maxY - minY) * iy / (ny - 1);
          const z = minZ + (maxZ - minZ) * iz / (nz - 1);
          const idx = (iz * ny + iy) * nx + ix;
          den[idx] = fbm(x * 1.35 + 11.3, y * 1.35 + 4.2, z * 1.35 - 6.7);
          curl(x, y, z, tmp);
          const l = Math.hypot(tmp[0], tmp[1], tmp[2]) || 1;
          flow[idx * 3] = tmp[0] / l; flow[idx * 3 + 1] = tmp[1] / l; flow[idx * 3 + 2] = tmp[2] / l;
        }
      }
    }
    const gx = nx - 1, gy = ny - 1, gz = nz - 1;
    const cell = (x, y, z) => {
      const fx = clamp((x - minX) / (maxX - minX), 0, 1) * gx;
      const fy = clamp((y - minY) / (maxY - minY), 0, 1) * gy;
      const fz = clamp((z - minZ) / (maxZ - minZ), 0, 1) * gz;
      const ix = Math.min(gx - 1, Math.floor(fx)), iy = Math.min(gy - 1, Math.floor(fy)), iz = Math.min(gz - 1, Math.floor(fz));
      return { ix, iy, iz, tx: fx - ix, ty: fy - iy, tz: fz - iz };
    };
    function sampleDensity(x, y, z) {
      const c = cell(x, y, z);
      const i000 = (c.iz * ny + c.iy) * nx + c.ix;
      const d000 = den[i000], d100 = den[i000 + 1];
      const d010 = den[i000 + nx], d110 = den[i000 + nx + 1];
      const d001 = den[i000 + nx * ny], d101 = den[i000 + nx * ny + 1];
      const d011 = den[i000 + nx * ny + nx], d111 = den[i000 + nx * ny + nx + 1];
      const x00 = d000 + (d100 - d000) * c.tx;
      const x10 = d010 + (d110 - d010) * c.tx;
      const x01 = d001 + (d101 - d001) * c.tx;
      const x11 = d011 + (d111 - d011) * c.tx;
      const y0 = x00 + (x10 - x00) * c.ty;
      const y1 = x01 + (x11 - x01) * c.ty;
      return y0 + (y1 - y0) * c.tz;
    }
    function sampleFlow(x, y, z, out) {
      const c = cell(x, y, z);
      const i000 = ((c.iz * ny + c.iy) * nx + c.ix) * 3;
      const sx = 3, sy = nx * 3, sz = nx * ny * 3;
      out[0] = 0; out[1] = 0; out[2] = 0;
      const ws = [0, 0];
      for (let k = 0; k < 2; k++) {
        const wx = k ? c.tx : 1 - c.tx;
        for (let j = 0; j < 2; j++) {
          const wy = j ? c.ty : 1 - c.ty;
          for (let i = 0; i < 2; i++) {
            const wz = i ? c.tz : 1 - c.tz;
            const w = wx * wy * wz;
            const base = i000 + i * sz + j * sy + k * sx;
            out[0] += w * flow[base]; out[1] += w * flow[base + 1]; out[2] += w * flow[base + 2];
          }
        }
      }
      ws[0] = out[0]; ws[1] = out[1];
      out[0] *= 1.35; out[1] *= 1.35; out[2] *= 1.35;
    }
    return { sampleDensity, sampleFlow };
  }

  // ---------- GLSL ----------
  const QUAD_VS = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const POINT_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  // 柔和径向星尘：高斯核心 + 羽化外缘
  float g = exp(-d2 * 4.4) - 0.0123;
  g = max(g, 0.0) * smoothstep(1.0, 0.72, sqrt(d2));
  float a = g * vAlpha;
  outColor = vec4(vColor * a, a);
}`;

  const WORLD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aStart;
layout(location=2) in vec3 aEnd;
layout(location=3) in vec3 aSwirl;
layout(location=4) in vec3 aFlow;
layout(location=5) in vec3 aColor;
layout(location=6) in vec4 aData;
layout(location=7) in float aParam;
layout(location=8) in vec3 aScatter;
uniform vec3 uCamTarget;
uniform float uYaw, uPitch, uDist, uZoom, uFocal, uCx, uCy, uW, uH, uDpr;
uniform float uTime, uTb, uEf, uMode, uAlpha, uWaveMix, uMaxSize, uScatter;
out vec3 vColor;
out float vAlpha;
void main() {
  vec3 pos;
  float seed = aData.y;
  if (uMode < 1.5) {
    float eb = 1.0 - (1.0 - uTb) * (1.0 - uTb);
    pos = mix(aStart, aEnd, eb);
  } else if (uMode < 2.5) {
    float sw = sin(3.14159265 * uEf);
    pos = mix(aEnd, aPos, uEf) + aSwirl * sw;
  } else {
    // 树形态：呼吸 + curl-noise 驱动的轻微漂移
    vec3 treePos = aPos;
    float breath = 1.0 + 0.012 * sin(uTime * 0.62 + treePos.y * 1.6 + seed * 6.2831);
    treePos.xz *= breath;
    float ft = uTime * (0.32 + 0.28 * aData.z) + seed * 6.2831;
    treePos += aFlow * (0.030 * sin(ft) + 0.014 * sin(ft * 0.61 + 1.7));

    // 散开态：星尘银河 / 星环，缓慢旋转 + curl 漂移
    vec3 sc = aScatter;
    float sa = uTime * 0.028 * (0.55 + 0.45 * aData.z);
    float ca = cos(sa), sna = sin(sa);
    sc.xz = vec2(sc.x * ca - sc.z * sna, sc.x * sna + sc.z * ca);
    sc += aFlow * (0.045 * sin(uTime * 0.35 + seed * 6.2831));
    sc.y += 0.03 * sin(uTime * 0.5 + seed * 9.0);

    // 树 → 银河过渡：缓动混合 + 中段旋涡力场 + 星爆式呼吸波动
    float es = uScatter * uScatter * (3.0 - 2.0 * uScatter);
    vec3 posS = mix(treePos, sc, es);
    float mid = sin(3.14159265 * es);
    float va = mid * (0.55 + 0.55 * seed);
    float c2 = cos(va), s2 = sin(va);
    posS.xz = vec2(posS.x * c2 - posS.z * s2, posS.x * s2 + posS.z * c2);
    posS.y += mid * 0.16 * sin(seed * 14.0 + posS.x * 2.3 + posS.z * 1.7);
    pos = posS;
  }
  vec3 p = pos - uCamTarget;
  float cy = cos(uYaw), sy = sin(uYaw), cp = cos(uPitch), sp = sin(uPitch);
  float x1 = p.x * cy - p.z * sy;
  float z1 = p.x * sy + p.z * cy;
  float y1 = p.y * cp - z1 * sp;
  float z2 = p.y * sp + z1 * cp;
  float zc = uDist - z2;
  if (zc < 0.3) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec3(0.0); vAlpha = 0.0;
    return;
  }
  float unit = uFocal * uZoom / zc;
  float sx = uCx + x1 * unit;
  float sy2 = uCy - y1 * unit;
  gl_Position = vec4(sx / uW * 2.0 - 1.0, 1.0 - sy2 / uH * 2.0, 0.0, 1.0);

  float depthT = clamp((z2 + 1.05) / 2.1, 0.0, 1.0);
  float depthMul = mix(0.86, 1.0, depthT);
  // 生命周期式闪烁 + 偶发星芒
  float tw = 0.72 + 0.28 * sin(uTime * (0.45 + aData.z) + seed * 6.2831);
  float glint = pow(max(0.0, sin(uTime * (0.8 + aData.z * 1.7) + seed * 31.0)), 12.0);
  float wave = mix(1.0, 0.66 + 0.34 * sin(uTime * 1.25 - aParam * 23.0 + seed * 4.0), uWaveMix);
  float bright = (tw + glint * 0.85) * mix(1.0, wave, uWaveMix) * depthMul * uAlpha;

  float sizeCss = max(aData.x * unit * 2.0 * (0.86 + 0.18 * tw), 1.15);
  gl_PointSize = max(1.0, min(sizeCss * uDpr, uMaxSize));
  vColor = aColor * (aData.w * bright);
  vAlpha = 1.0;
}`;

  const HEART_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aLocal;
layout(location=1) in vec3 aColor;
layout(location=2) in vec4 aData;
uniform vec2 uCenter;   // 屏幕像素
uniform float uUnit;    // 每世界单位的像素数
uniform float uTime, uAlpha, uDpr, uMaxSize;
out vec3 vColor;
out float vAlpha;
void main() {
  float seed = aData.y;
  float scale = 0.24 * uUnit * (1.0 + 0.045 * sin(uTime * 2.1));
  vec2 offset = vec2(aLocal.x, -aLocal.y) * scale;
  // 轻微呼吸漂移
  offset += vec2(sin(uTime * 0.7 + seed * 9.0), cos(uTime * 0.6 + seed * 7.0)) * (0.014 * scale);
  vec2 px = uCenter + offset;
  gl_Position = vec4(px.x / uW * 2.0 - 1.0, 1.0 - px.y / uH * 2.0, 0.0, 1.0);
  float tw = 0.72 + 0.28 * sin(uTime * (0.7 + aData.z) + seed * 6.2831);
  float glint = pow(max(0.0, sin(uTime * (1.1 + aData.z * 1.6) + seed * 23.0)), 10.0);
  float bright = (tw + glint * 0.9) * uAlpha;
  float sizeCss = max(aData.x * uUnit * 2.0 * (0.86 + 0.18 * tw), 1.1);
  gl_PointSize = max(1.0, min(sizeCss * uDpr, uMaxSize));
  vColor = aColor * (aData.w * bright);
  vAlpha = 1.0;
}`;
  // Heart 顶点着色器需要 uW/uH
  const HEART_VS_FULL = HEART_VS.replace('uniform float uTime, uAlpha, uDpr, uMaxSize;', 'uniform float uTime, uAlpha, uDpr, uMaxSize, uW, uH;');

  const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv + uTexel * vec2(-0.5, -0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25;
  float br = max(c.r, max(c.g, c.b));
  float w = smoothstep(uThreshold, uThreshold + uKnee, br);
  outColor = vec4(c * w, 1.0);
}`;

  const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.227027;
  c += texture(uTex, vUv + uDir * 1.3846).rgb * 0.316216;
  c += texture(uTex, vUv - uDir * 1.3846).rgb * 0.316216;
  c += texture(uTex, vUv + uDir * 3.2308).rgb * 0.070270;
  c += texture(uTex, vUv - uDir * 3.2308).rgb * 0.070270;
  outColor = vec4(c, 1.0);
}`;

  const COPY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv + uTexel * vec2(-0.5, -0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-0.5, 0.5)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  outColor = vec4(c * 0.25, 1.0);
}`;

  const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloomA;
uniform sampler2D uBloomB;
uniform float uExposure;
uniform float uAspect;
out vec4 outColor;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloomA = texture(uBloomA, vUv).rgb;
  vec3 bloomB = texture(uBloomB, vUv).rgb;
  vec3 col = scene + bloomA * 0.28 + bloomB * 0.50;
  col = aces(col * uExposure);
  col = pow(col, vec3(1.0 / 2.2));
  // 近黑星空底色 + 轻微暗角
  vec2 p = vUv - 0.5;
  p.x *= uAspect;
  float vig = smoothstep(0.95, 0.22, length(p) * 1.15);
  vec3 bg = mix(vec3(0.007, 0.006, 0.011), vec3(0.020, 0.011, 0.019), vig);
  col = col * mix(0.80, 1.0, vig) + bg;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  // ---------- 主工厂 ----------
  CH.createGLRenderer = function createGLRenderer(canvas, opts) {
    let gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true, antialias: false, depth: false, stencil: false,
        premultipliedAlpha: false, powerPreference: 'high-performance'
      });
    } catch (e) { gl = null; }
    if (!gl) return null;

    const geom = opts.geom;
    const timings = opts.timings;
    const lowFx = !!opts.lowFx;
    const field = createNoiseField();
    const palette = {};
    for (const k in HEX) palette[k] = hexLin(HEX[k]);

    // 是否支持浮点颜色缓冲（HDR）；否则退回 RGBA8
    const canHDR = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const MAX_POINT = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) || [1, 64])[1] || 64;

    // ---- 着色器工具 ----
    function compile(type, src) {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s); return null;
      }
      return s;
    }
    function link(vsSrc, fsSrc) {
      const vs = compile(gl.VERTEX_SHADER, vsSrc); if (!vs) return null;
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc); if (!fs) { gl.deleteShader(vs); return null; }
      const p = gl.createProgram();
      if (!p) { gl.deleteShader(vs); gl.deleteShader(fs); return null; }
      gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
      gl.deleteShader(vs); gl.deleteShader(fs);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl.deleteProgram(p); return null; }
      return p;
    }
    function uniforms(p, names) {
      const o = {};
      for (const n of names) o[n] = gl.getUniformLocation(p, n);
      return o;
    }
    const worldProg = link(WORLD_VS, POINT_FS); if (!worldProg) return null;
    const heartProg = link(HEART_VS_FULL, POINT_FS); if (!heartProg) return null;
    const brightProg = link(QUAD_VS, BRIGHT_FS); if (!brightProg) return null;
    const blurProg = link(QUAD_VS, BLUR_FS); if (!blurProg) return null;
    const copyProg = link(QUAD_VS, COPY_FS); if (!copyProg) return null;
    const compProg = link(QUAD_VS, COMPOSITE_FS); if (!compProg) return null;

    const worldU = uniforms(worldProg, ['uCamTarget', 'uYaw', 'uPitch', 'uDist', 'uZoom', 'uFocal', 'uCx', 'uCy', 'uW', 'uH', 'uDpr', 'uTime', 'uTb', 'uEf', 'uMode', 'uAlpha', 'uWaveMix', 'uMaxSize', 'uScatter']);
    const heartU = uniforms(heartProg, ['uCenter', 'uUnit', 'uTime', 'uAlpha', 'uDpr', 'uMaxSize', 'uW', 'uH']);
    const brightU = uniforms(brightProg, ['uTex', 'uTexel', 'uThreshold', 'uKnee']);
    const blurU = uniforms(blurProg, ['uTex', 'uDir']);
    const copyU = uniforms(copyProg, ['uTex', 'uTexel']);
    const compU = uniforms(compProg, ['uScene', 'uBloomA', 'uBloomB', 'uExposure', 'uAspect']);

    // ---- 全屏四边形 ----
    const quadVAO = gl.createVertexArray();
    gl.bindVertexArray(quadVAO);
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // ---- 粒子数据生成 ----
    function buildWorldData(treeCount, mistCount, groundCount) {
      const { bottomY, topY, baseR, tiers, tierTop, tierSkirt, tierCurve, turns, startAngle } = geom;
      const coneR = (t) => baseR * Math.pow(Math.max(0, 1 - t), 1.04);
      const spiralAng = (t) => startAngle + t * turns * TAU;
      const tierBase = (t) => {
        const f = ((t * tiers) % 1 + 1) % 1;
        return { f, r: coneR(t) * (tierTop + tierSkirt * Math.pow(1 - f, tierCurve)) };
      };
      const lineAt = (t) => {
        const r = coneR(t), a = spiralAng(t);
        return { x: Math.cos(a) * r, y: bottomY + (topY - bottomY) * t, z: Math.sin(a) * r };
      };
      const f3 = [0, 0, 0];
      const tmpc = [0, 0, 0];

      function pickColor(list, weights) {
        let r = Math.random(), s = 0;
        for (let i = 0; i < list.length; i++) { s += weights[i]; if (r <= s) return palette[list[i]]; }
        return palette[list[list.length - 1]];
      }
      const W_SURF = [['pale', 'roseLight', 'rose', 'dusty', 'champagne', 'warm'], [0.14, 0.28, 0.26, 0.15, 0.10, 0.07]];
      const W_INNER = [['pale', 'roseLight', 'champagne', 'warm', 'rose'], [0.28, 0.20, 0.20, 0.17, 0.15]];
      const W_OUTER = [['dusty', 'rose', 'pale', 'dustyDeep', 'roseDeep'], [0.34, 0.28, 0.20, 0.10, 0.08]];
      const W_GLINT = [['warm', 'champagne', 'pale', 'roseLight'], [0.36, 0.30, 0.2, 0.14]];
      const W_MIST = [['pale', 'roseLight', 'rose', 'champagne', 'warm'], [0.26, 0.27, 0.20, 0.17, 0.10]];
      const W_GROUND = [['dusty', 'rose', 'pale', 'champagne', 'roseLight'], [0.24, 0.26, 0.22, 0.14, 0.14]];

      // 每层的粒子数按该层近似面积（半径）加权：下宽上窄，避免上部过密发白、下部发空
      const tierCum = [];
      let tierWeightSum = 0;
      for (let k = 0; k < tiers; k++) {
        const tm = (k + 0.5) / tiers;
        tierWeightSum += Math.pow(1 - tm, 1.04) + 0.05;
        tierCum.push(tierWeightSum);
      }
      const pickTier = () => {
        const r = Math.random() * tierWeightSum;
        for (let k = 0; k < tiers; k++) if (r <= tierCum[k]) return k;
        return tiers - 1;
      };

      const total = treeCount + mistCount + groundCount;
      const data = new Float32Array(total * 26);
      let vi = 0;
      const put = (px, py, pz, sx, sy, sz, ex, ey, ez, swx, swy, swz, flx, fly, flz, col, size, phase, tws, inten, param, scx, scy, scz) => {
        const o = vi * 26; vi++;
        data[o] = px; data[o + 1] = py; data[o + 2] = pz;
        data[o + 3] = sx; data[o + 4] = sy; data[o + 5] = sz;
        data[o + 6] = ex; data[o + 7] = ey; data[o + 8] = ez;
        data[o + 9] = swx; data[o + 10] = swy; data[o + 11] = swz;
        data[o + 12] = flx; data[o + 13] = fly; data[o + 14] = flz;
        data[o + 15] = col[0]; data[o + 16] = col[1]; data[o + 17] = col[2];
        data[o + 18] = size; data[o + 19] = phase; data[o + 20] = tws; data[o + 21] = inten; data[o + 22] = param;
        data[o + 23] = scx; data[o + 24] = scy; data[o + 25] = scz;
      };

      // ---- 树体 ----
      for (let i = 0; i < treeCount; i++) {
        const roll = Math.random();
        let type, t, ang, rad, envBase, f, tier, lip, yOff;
        if (roll < 0.62) {
          // 表面裙摆层：每个 tier 选高度，靠近层底（f 小）更密，让层与层之间有暗隙
          type = 0;
          tier = pickTier();
          f = Math.random() < 0.20 ? Math.random() : Math.pow(Math.random(), 1.85);
          t = (tier + f) / tiers;
          ang = Math.random() * TAU;
          const tb = tierBase(t); envBase = tb.r;
          lip = Math.pow(1 - f, 1.25);
          const lobes = 0.06 * Math.cos(ang * 11 + tier * 2.1) + 0.038 * Math.cos(ang * 17 - tier * 1.4) + 0.022 * Math.cos(ang * 29 + tier * 0.7);
          rad = envBase * (1 + lobes * lip) * rand(0.935, 1.01);
          yOff = -0.042 * lip * (0.4 + 0.6 * Math.random());
        } else if (roll < 0.80) {
          // 内部体积（面积均匀）
          type = 1;
          t = 1 - Math.sqrt(Math.random());
          ang = Math.random() * TAU;
          const tb = tierBase(t);
          rad = tb.r * Math.pow(Math.random(), 0.55) * 0.82;
          yOff = 0;
        } else {
          // 外层游离星尘：把硬边缘打散成光雾
          type = 2;
          tier = pickTier();
          f = Math.random() < 0.3 ? Math.random() : Math.pow(Math.random(), 1.5);
          t = (tier + f) / tiers;
          ang = Math.random() * TAU;
          const tb = tierBase(t); envBase = tb.r;
          lip = Math.pow(1 - f, 1.25);
          const lobes = 0.06 * Math.cos(ang * 11 + tier * 2.1) + 0.038 * Math.cos(ang * 17 - tier * 1.4) + 0.022 * Math.cos(ang * 29 + tier * 0.7);
          const out = 0.015 + Math.pow(Math.random(), 2.2) * 0.30;
          rad = envBase * (1.02 + out) * (1 + lobes * lip);
          yOff = rand(-0.03, 0.07);
        }
        let x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
        let y = bottomY + (topY - bottomY) * t + yOff;
        // 分形噪声：让云团有疏密和体积
        const dens = field.sampleDensity(x * 1.5, y * 1.5, z * 1.5);
        const nscale = 0.965 + 0.07 * dens;
        x *= nscale; z *= nscale;
        y += (dens - 0.5) * 0.025;
        field.sampleFlow(x * 1.15, y * 1.15, z * 1.15, f3);
        const famp = rand(0.55, 1.0);

        // 爆开起点：主螺旋线上随机一点
        const lt = Math.random();
        const lp = lineAt(lt);
        const sx = lp.x + rand(-0.02, 0.02), sy = lp.y + rand(-0.02, 0.02), sz = lp.z + rand(-0.02, 0.02);
        const rl = Math.hypot(lp.x, lp.z) || 1;
        let dx = (lp.x / rl) * rand(0.35, 1.05) + rand(-0.5, 0.5);
        let dy = rand(-0.55, 0.65) + 0.12;
        let dz = (lp.z / rl) * rand(0.35, 1.05) + rand(-0.5, 0.5);
        const dl = Math.hypot(dx, dy, dz) || 1;
        dx /= dl; dy /= dl; dz /= dl;
        const speed = rand(0.14, 0.46);
        const ex = sx + dx * speed, ey = sy + dy * speed - 0.12, ez = sz + dz * speed;
        const vx = x - ex, vz = z - ez, vl = Math.hypot(vx, vz) || 1;
        const side = Math.random() < 0.5 ? -1 : 1, swAmp = rand(0.025, 0.11);
        const swx = (-vz / vl) * side * swAmp, swz = (vx / vl) * side * swAmp;

        // 颜色与强度
        let col, size, inten;
        if (type === 0) {
          col = pickColor(W_SURF[0], W_SURF[1]);
          size = rand(0.0030, 0.0072);
          inten = rand(0.11, 0.25) * (0.82 + 0.36 * dens);
        } else if (type === 1) {
          col = pickColor(W_INNER[0], W_INNER[1]);
          size = rand(0.0028, 0.0066);
          inten = rand(0.07, 0.15) * (0.8 + 0.4 * dens);
        } else {
          col = pickColor(W_OUTER[0], W_OUTER[1]);
          size = rand(0.0021, 0.0050);
          inten = rand(0.03, 0.075) * (0.7 + 0.6 * dens);
        }
        // 约 2.2% 的亮星芒：只让这些高光进入 Bloom
        if (type < 2 && Math.random() < 0.022) {
          col = pickColor(W_GLINT[0], W_GLINT[1]);
          size = rand(0.0075, 0.014);
          inten = rand(0.60, 0.95);
        }
        // 打散目标：围绕相册的星尘银河 / 星环（外层更散）
        const outerScatter = type === 2;
        const rr = outerScatter ? (1.15 + Math.pow(Math.random(), 0.6) * 1.55) : (0.95 + Math.pow(Math.random(), 0.65) * 1.05);
        const sa = Math.random() * TAU + rr * (outerScatter ? 1.1 : 2.0);
        const scx = Math.cos(sa) * rr * 1.05;
        const scy = Math.sin(sa) * rr * 0.68 + (outerScatter ? rand(-0.25, 0.25) : rand(-0.12, 0.12));
        const scz = gauss() * (outerScatter ? 0.65 : 0.45);
        put(x, y, z, sx, sy, sz, ex, ey, ez, swx, 0, swz,
          f3[0] * famp, f3[1] * famp, f3[2] * famp, col, size, Math.random(), rand(0.45, 2.2), inten, 0, scx, scy, scz);
      }

      // ---- 螺旋粒子雾带（不是硬线） ----
      for (let i = 0; i < mistCount; i++) {
        const t = Math.random();
        const ang = spiralAng(t) + gauss() * 0.105;
        const rr = coneR(t) * (1 + gauss() * 0.035) + gauss() * 0.02;
        const y = bottomY + (topY - bottomY) * t + gauss() * 0.032;
        const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr;
        field.sampleFlow(x, y, z, f3);
        let col = pickColor(W_MIST[0], W_MIST[1]);
        let size = rand(0.0042, 0.0105);
        let inten = rand(0.05, 0.11);
        if (Math.random() < 0.05) { col = palette.champagne; size = rand(0.0065, 0.0115); inten = rand(0.11, 0.17); }
        put(x, y, z, x, y, z, x, y, z, 0, 0, 0, f3[0] * 0.5, f3[1] * 0.5, f3[2] * 0.5,
          col, size, Math.random(), rand(0.4, 1.3), inten, t, x, y, z);
      }

      // ---- 地面光池 / 散落星尘 ----
      for (let i = 0; i < groundCount; i++) {
        const ang = Math.random() * TAU;
        let rr = baseR * (0.32 + Math.pow(Math.random(), 0.75) * 0.82);
        if (Math.random() < 0.16) rr += baseR * rand(0.05, 0.33);
        const x = Math.cos(ang) * rr * 1.12, z = Math.sin(ang) * rr * 0.80;
        const y = bottomY - 0.065 + gauss() * 0.02 - 0.02 * (rr / baseR);
        field.sampleFlow(x, y, z, f3);
        let col = pickColor(W_GROUND[0], W_GROUND[1]);
        let size = rand(0.0025, 0.0068);
        let inten = rand(0.03, 0.075);
        if (i < 70) { col = palette.pale; size = rand(0.018, 0.040); inten = rand(0.010, 0.024); }
        else if (Math.random() < 0.04) { col = palette.champagne; size = rand(0.006, 0.011); inten = rand(0.08, 0.13); }
        put(x, y, z, x, y, z, x, y, z, 0, 0, 0, f3[0] * 0.35, f3[1] * 0.35, f3[2] * 0.35,
          col, size, Math.random(), rand(0.4, 1.2), inten, 0, x, y, z);
      }
      return data;
    }

    function buildHeartData(count) {
      const data = new Float32Array(count * 9);
      const W_HEART = [['rose', 'roseLight', 'pale', 'champagne', 'warm'], [0.26, 0.30, 0.22, 0.12, 0.10]];
      // 按弧长均匀采样爱心轮廓，避免参数 t 在底部尖角处堆积成竖刺
      const N = 480;
      const hxs = new Float32Array(N + 1), hys = new Float32Array(N + 1), cum = new Float32Array(N + 1);
      let total = 0;
      for (let i = 0; i <= N; i++) {
        const th = (i / N) * TAU;
        const x = (16 * Math.pow(Math.sin(th), 3)) / 17;
        const y = (13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) / 17 + 0.35;
        hxs[i] = x; hys[i] = y;
        if (i > 0) total += Math.hypot(x - hxs[i - 1], y - hys[i - 1]);
        cum[i] = total;
      }
      const sampleCurve = () => {
        const target = Math.random() * total;
        let lo = 0, hi = N;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (cum[mid] <= target) lo = mid; else hi = mid;
        }
        const frac = (target - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]);
        return { x: hxs[lo] + (hxs[lo + 1] - hxs[lo]) * frac, y: hys[lo] + (hys[lo + 1] - hys[lo]) * frac };
      };
      for (let i = 0; i < count; i++) {
        const p = sampleCurve();
        const s = Math.random() < 0.55 ? rand(0.94, 1.02) : Math.pow(Math.random(), 0.5) * 0.9;
        const px = p.x * s + rand(-0.006, 0.006);
        const py = p.y * s + rand(-0.006, 0.006);
        let r = Math.random(), acc = 0, ci = 0;
        for (let k = 0; k < W_HEART[1].length; k++) { acc += W_HEART[1][k]; if (r <= acc) { ci = k; break; } }
        let col = palette[W_HEART[0][ci]];
        let size = rand(0.0028, 0.0064), inten = rand(0.16, 0.36);
        if (Math.random() < 0.07) {
          const gr = Math.random();
          col = gr < 0.4 ? palette.pale : (gr < 0.75 ? palette.champagne : palette.warm);
          size = rand(0.007, 0.012); inten = rand(0.6, 0.95);
        }
        const o = i * 9;
        data[o] = px; data[o + 1] = py;
        data[o + 2] = col[0]; data[o + 3] = col[1]; data[o + 4] = col[2];
        data[o + 5] = size; data[o + 6] = Math.random(); data[o + 7] = rand(0.5, 1.9); data[o + 8] = inten;
      }
      return data;
    }

    // 数量：按屏幕面积 + 低配模式
    const area = (opts.width || 390) * (opts.height || 844);
    let treeCount;
    if (lowFx) treeCount = 26000;
    else if (area > 520000) treeCount = 260000;
    else if (area > 360000) treeCount = 200000;
    else treeCount = 180000;
    if ((opts.width || 390) < 360) treeCount = Math.min(treeCount, 150000);
    const mistCount = Math.max(2600, Math.round(treeCount * 0.14));
    const groundCount = Math.max(1400, Math.round(treeCount * 0.035));
    const heartCount = Math.max(650, Math.round(treeCount * 0.0065));

    const worldData = buildWorldData(treeCount, mistCount, groundCount);
    const heartData = buildHeartData(heartCount);
    const treeOffset = 0, mistOffset = treeCount, groundOffset = treeCount + mistCount;

    // ---- VAO ----
    function makeWorldVAO(data) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 26 * 4;
      const attr = (loc, size, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); };
      attr(0, 3, 0); attr(1, 3, 12); attr(2, 3, 24); attr(3, 3, 36); attr(4, 3, 48); attr(5, 3, 60); attr(6, 4, 72); attr(7, 1, 88); attr(8, 3, 92);
      gl.bindVertexArray(null);
      return vao;
    }
    function makeHeartVAO(data) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 9 * 4;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 20);
      gl.bindVertexArray(null);
      return vao;
    }
    const worldVAO = makeWorldVAO(worldData);
    const heartVAO = makeHeartVAO(heartData);

    // ---- FBO ----
    let targetW = 0, targetH = 0;
    let sceneT = null, halfA = null, halfB = null, quarterA = null, quarterB = null;
    function makeTarget(w, h, hdr) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const internal = hdr ? gl.RGBA16F : gl.RGBA8;
      const type = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo, w, h };
    }
    function deleteTarget(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } }
    function ensureTargets(cssW, cssH, dpr) {
      const sw = Math.max(2, Math.round(cssW * dpr)), sh = Math.max(2, Math.round(cssH * dpr));
      if (sw === targetW && sh === targetH && sceneT) return;
      targetW = sw; targetH = sh;
      [sceneT, halfA, halfB, quarterA, quarterB].forEach(deleteTarget);
      sceneT = makeTarget(sw, sh, canHDR);
      const hw = Math.max(2, sw >> 1), hh = Math.max(2, sh >> 1);
      const qw = Math.max(2, sw >> 2), qh = Math.max(2, sh >> 2);
      halfA = makeTarget(hw, hh, canHDR); halfB = makeTarget(hw, hh, canHDR);
      quarterA = makeTarget(qw, qh, canHDR); quarterB = makeTarget(qw, qh, canHDR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // CSS 像素尺寸
    let cssW = 390, cssH = 844, dpr = 1;
    function resize(w, h, d) {
      cssW = w; cssH = h; dpr = d;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ensureTargets(cssW, cssH, dpr);
    }

    function bindTex(unit, tex) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    function drawQuad() {
      gl.bindVertexArray(quadVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    // 世界坐标投影（用于把爱心中心、相机等换算到屏幕）
    function projectPoint(st, x, y, z) {
      let px = x - st.cam.tx, py = y - st.cam.ty, pz = z - st.cam.tz;
      const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
      const cp = Math.cos(geom.pitch), sp = Math.sin(geom.pitch);
      const x1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
      const y1 = py * cp - z1 * sp, z2 = py * sp + z1 * cp;
      const zc = geom.dist - z2;
      const unit = st.focal * st.cam.zoom / Math.max(zc, 0.25);
      return { x: st.cx + x1 * unit, y: st.cy - y1 * unit, unit };
    }

    let drawn = 0;
    let heartDrawn = 0;
    let heartPos = null;
    function render(st) {
      const sw = canvas.width, sh = canvas.height;
      ensureTargets(st.w, st.h, st.dpr);
      // 计算模式
      let mode = 3, tb = 1, ef = 1;
      let heartFade = 0, groundFade = 0, mistFade = 0;
      const active = st.phase === 'burst' || st.phase === 'ready';
      if (st.phase === 'burst') {
        const local = st.phaseT;
        tb = clamp(local / timings.burstDur, 0, 1);
        if (local < timings.formStart) { mode = 1; ef = 0; }
        else {
          ef = easeInOutCubic(clamp((local - timings.formStart) / timings.formDur, 0, 1));
          mode = ef >= 0.999 ? 3 : 2;
        }
        heartFade = clamp((ef - 0.62) / 0.38, 0, 1);
        groundFade = clamp((ef - 0.45) / 0.55, 0, 1) * 0.95;
        mistFade = clamp((ef - 0.28) / 0.72, 0, 1);
      } else if (st.phase === 'ready') {
        heartFade = 1; groundFade = 1; mistFade = 1;
      }
      const sc = clamp(st.scatter || 0, 0, 1);
      const scSmooth = sc * sc * (3 - 2 * sc);
      const fadeOut = 1 - scSmooth;
      heartFade *= fadeOut; groundFade *= fadeOut; mistFade *= fadeOut;
      const q = st.quality == null ? 1 : st.quality;
      const drawTree = Math.max(2000, Math.min(treeCount, Math.round(treeCount * q)));
      const drawMist = Math.max(800, Math.min(mistCount, Math.round(mistCount * q)));
      const drawGround = Math.max(400, Math.min(groundCount, Math.round(groundCount * q)));
      drawn = active ? drawTree : 0;

      // ===== 场景 HDR =====
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fbo);
      gl.viewport(0, 0, sw, sh);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (active) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(worldProg);
        gl.uniform3f(worldU.uCamTarget, st.cam.tx, st.cam.ty, st.cam.tz);
        gl.uniform1f(worldU.uYaw, st.yaw); gl.uniform1f(worldU.uPitch, geom.pitch);
        gl.uniform1f(worldU.uDist, geom.dist); gl.uniform1f(worldU.uZoom, st.cam.zoom); gl.uniform1f(worldU.uFocal, st.focal);
        gl.uniform1f(worldU.uCx, st.cx); gl.uniform1f(worldU.uCy, st.cy);
        gl.uniform1f(worldU.uW, st.w); gl.uniform1f(worldU.uH, st.h); gl.uniform1f(worldU.uDpr, st.dpr);
        gl.uniform1f(worldU.uTime, st.time); gl.uniform1f(worldU.uTb, tb); gl.uniform1f(worldU.uEf, ef);
        gl.uniform1f(worldU.uMaxSize, MAX_POINT);
        gl.uniform1f(worldU.uScatter, sc);
        gl.bindVertexArray(worldVAO);
        // 树体
        gl.uniform1f(worldU.uMode, mode); gl.uniform1f(worldU.uAlpha, 1); gl.uniform1f(worldU.uWaveMix, 0);
        gl.drawArrays(gl.POINTS, treeOffset, drawTree);
        // 螺旋雾带
        if (mistFade > 0.002) {
          gl.uniform1f(worldU.uMode, 3); gl.uniform1f(worldU.uAlpha, mistFade); gl.uniform1f(worldU.uWaveMix, 1);
          gl.drawArrays(gl.POINTS, mistOffset, drawMist);
        }
        // 地面光池
        if (groundFade > 0.002) {
          gl.uniform1f(worldU.uMode, 3); gl.uniform1f(worldU.uAlpha, groundFade); gl.uniform1f(worldU.uWaveMix, 0);
          gl.drawArrays(gl.POINTS, groundOffset, drawGround);
        }
        // 爱心
        if (heartFade > 0.002) {
          gl.useProgram(heartProg);
          gl.uniform1f(heartU.uTime, st.time); gl.uniform1f(heartU.uAlpha, heartFade);
          gl.uniform1f(heartU.uDpr, st.dpr); gl.uniform1f(heartU.uMaxSize, MAX_POINT);
          gl.uniform1f(heartU.uW, st.w); gl.uniform1f(heartU.uH, st.h);
          const hc = projectPoint(st, 0, geom.starY, 0);
          gl.uniform2f(heartU.uCenter, hc.x, hc.y);
          gl.uniform1f(heartU.uUnit, hc.unit);
          heartPos = { x: +hc.x.toFixed(1), y: +hc.y.toFixed(1), unit: +hc.unit.toFixed(1) };
          gl.bindVertexArray(heartVAO);
          gl.drawArrays(gl.POINTS, 0, heartCount);
          heartDrawn = heartCount;
        }
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
      }

      // ===== Bloom =====
      const hw = halfA.w, hh = halfA.h, qw = quarterA.w, qh = quarterA.h;
      gl.disable(gl.BLEND);
      gl.useProgram(brightProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, halfA.fbo);
      gl.viewport(0, 0, hw, hh);
      bindTex(0, sceneT.tex);
      gl.uniform1i(brightU.uTex, 0);
      gl.uniform2f(brightU.uTexel, 1 / sw, 1 / sh);
      gl.uniform1f(brightU.uThreshold, 0.58);
      gl.uniform1f(brightU.uKnee, 0.28);
      drawQuad();

      function blurPass(src, dst, dx, dy) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.useProgram(blurProg);
        bindTex(0, src.tex);
        gl.uniform1i(blurU.uTex, 0);
        gl.uniform2f(blurU.uDir, dx, dy);
        drawQuad();
      }
      blurPass(halfA, halfB, 1 / hw, 0);
      blurPass(halfB, halfA, 0, 1 / hh);

      // 下采样到 1/4 并模糊
      gl.bindFramebuffer(gl.FRAMEBUFFER, quarterA.fbo);
      gl.viewport(0, 0, qw, qh);
      gl.useProgram(copyProg);
      bindTex(0, halfA.tex);
      gl.uniform1i(copyU.uTex, 0);
      gl.uniform2f(copyU.uTexel, 1 / hw, 1 / hh);
      drawQuad();
      blurPass(quarterA, quarterB, 1 / qw, 0);
      blurPass(quarterB, quarterA, 0, 1 / qh);

      // ===== 合成到屏幕 =====
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, sw, sh);
      gl.useProgram(compProg);
      bindTex(0, sceneT.tex); gl.uniform1i(compU.uScene, 0);
      bindTex(1, halfA.tex); gl.uniform1i(compU.uBloomA, 1);
      bindTex(2, quarterA.tex); gl.uniform1i(compU.uBloomB, 2);
      gl.uniform1f(compU.uExposure, 1.15);
      gl.uniform1f(compU.uAspect, sw / sh);
      drawQuad();
      gl.bindVertexArray(null);
    }

    return {
      render, resize,
      info() { return { renderer: 'webgl2', treeCount, mistCount, groundCount, heartCount, drawn, heartDrawn, heartPos, hdr: canHDR, maxPoint: MAX_POINT, glError: gl.getError() }; }
    };
  };
})();
