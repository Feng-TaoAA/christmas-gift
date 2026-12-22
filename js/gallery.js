/* 散开态的独立 3D 星轨环形相册层
   与树体粒子完全解耦：只负责卡片排布、环转、视差、点击照片。 */
(function () {
  'use strict';
  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  CH.createGallery = function createGallery(opts) {
    const photos = opts.photos || [];
    const root = document.getElementById('gallery');
    const n = photos.length;
    let visible = false;
    let viewerOpen = false;
    let rot = 0;
    let vel = 0;
    let dragging = false;
    let dragId = -1, lastX = 0, lastT = 0, moved = 0;
    let w = 390, h = 844;
    let baseMax = 118;
    let cards = [];

    root.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const p = photos[i];
      const el = document.createElement('div');
      el.className = 'gallery-card';
      el.dataset.index = String(i);
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', '查看第 ' + (i + 1) + ' 张照片');
      const img = document.createElement('img');
      img.src = p.thumb || p.src;
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      el.appendChild(img);
      root.appendChild(el);
      const aspect = (p.w && p.h) ? p.w / p.h : 1;
      el.addEventListener('click', (e) => {
        if (!visible || viewerOpen) return;
        if (moved > 8) return;
        if (opts.onOpen) opts.onOpen(i, el);
      });
      cards.push({ el, aspect, phase: Math.random() * TAU, bobSpeed: 0.5 + Math.random() * 0.5 });
    }

    function measure() {
      w = root.clientWidth || window.innerWidth || 390;
      h = root.clientHeight || window.innerHeight || 844;
      // 照片较多时自动缩小卡片，避免 15 张卡片在环形上互相压住
      baseMax = clamp(w * (n > 12 ? 0.23 : 0.29), 86, 138);
      for (const c of cards) {
        let bw, bh;
        if (c.aspect > 1) { bw = baseMax; bh = baseMax / c.aspect; }
        else { bh = baseMax; bw = baseMax * c.aspect; }
        c.bw = bw; c.bh = bh;
        c.el.style.width = bw + 'px';
        c.el.style.height = bh + 'px';
      }
    }

    function render(now) {
      const t = now / 1000;
      if (!dragging && visible && !viewerOpen) rot += 0.05 * 0.016;
      if (!dragging) {
        rot += vel * 0.016;
        vel *= 0.94;
      }
      const cx = w * 0.5;
      const cy = h * 0.45;
      const spread = Math.max(110, w * (n > 12 ? 0.43 : 0.40));
      for (let i = 0; i < n; i++) {
        const c = cards[i];
        const a = rot + (i * TAU) / n;
        const cosA = Math.cos(a);
        const depthN = (cosA + 1) * 0.5;
        const scale = 0.62 + 0.44 * depthN;
        const px = cx + Math.sin(a) * spread * (0.82 + 0.18 * depthN);
        const bob = Math.sin(t * c.bobSpeed + c.phase) * 4.5;
        const py = cy - (1 - depthN) * 20 + bob;
        const rotZ = Math.sin(a) * 6;
        const behind = cosA < -0.10;
        const op = behind ? 0 : clamp((cosA + 0.10) / 0.35, 0, 1) * (visible ? 1 : 0);
        c.el.style.transform =
          'translate3d(' + (px - c.bw / 2).toFixed(1) + 'px,' + (py - c.bh / 2).toFixed(1) + 'px,0) ' +
          'scale(' + scale.toFixed(4) + ') rotate(' + rotZ.toFixed(2) + 'deg)';
        c.el.style.opacity = op.toFixed(3);
        c.el.style.zIndex = String(Math.round(100 + depthN * 200));
        const on = visible && !viewerOpen && !behind && op > 0.25;
        if ((c.el.classList.contains('is-on')) !== on) c.el.classList.toggle('is-on', on);
        if (c.el.style.visibility !== (behind || !visible ? 'hidden' : 'visible')) {
          c.el.style.visibility = (behind || !visible) ? 'hidden' : 'visible';
        }
      }
      requestAnimationFrame(render);
    }

    root.addEventListener('pointerdown', (e) => {
      if (!visible || viewerOpen) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true; dragId = e.pointerId; lastX = e.clientX; lastT = performance.now(); moved = 0; vel = 0;
    });
    root.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== dragId) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dt = Math.max(0.008, (now - lastT) / 1000);
      rot -= dx * 0.006;
      vel = clamp(-dx * 0.006 / dt, -3.5, 3.5);
      moved += Math.abs(dx);
      lastX = e.clientX; lastT = now;
    });
    const endDrag = (e) => {
      if (!dragging || (e && e.pointerId !== dragId)) return;
      if (performance.now() - lastT > 90) vel = 0;
      dragging = false; dragId = -1;
      setTimeout(() => { moved = 0; }, 60);
    };
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', endDrag);
    window.addEventListener('pointerup', endDrag);
    root.addEventListener('wheel', (e) => {
      if (!visible || viewerOpen) return;
      e.preventDefault();
      rot += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.0022;
    }, { passive: false });

    function onResize() { measure(); }
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

    measure();
    requestAnimationFrame(render);

    return {
      show() {
        visible = true; viewerOpen = false;
        measure();
        root.classList.add('is-visible');
        root.setAttribute('aria-hidden', 'false');
      },
      hide() {
        visible = false;
        root.classList.remove('is-visible');
        root.setAttribute('aria-hidden', 'true');
        for (const c of cards) c.el.classList.remove('is-on');
      },
      setViewerOpen(flag) { viewerOpen = !!flag; },
      isVisible: () => visible,
      resize: measure
    };
  };
})();
