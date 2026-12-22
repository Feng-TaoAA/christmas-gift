/* 照片大图查看：
   点击挂件 → 照片卡片从树上位置飞向屏幕中央（过渡层）→ 落位后显示大图；
   左右切换 / 滑动 / 点空白 / 下滑 / Esc 关闭 */
(function () {
  'use strict';

  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});
  const pad2 = (n) => (n < 10 ? '0' + n : String(n));

  CH.createViewer = function createViewer(opts) {
    const photos = opts.photos || [];
    const viewer = document.getElementById('viewer');
    const card = document.getElementById('viewerCard');
    const img = document.getElementById('viewerImg');
    const backdrop = document.getElementById('viewerBackdrop');
    const closeBtn = document.getElementById('viewerClose');
    const prevBtn = document.getElementById('viewerPrev');
    const nextBtn = document.getElementById('viewerNext');
    const countEl = document.getElementById('viewerCount');
    const flyCard = document.getElementById('flyCard');
    const flyImg = document.getElementById('flyImg');

    let isOpen = false;
    let closing = false;
    let index = 0;
    let suppressClick = false;
    let suppressTimer = 0;
    let pointer = null;
    let lastFocus = null;
    let flyAnim = null;
    let landingTimer = 0;
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const isLanding = () => viewer.classList.contains('is-landing');

    function setPhoto(i) {
      if (!photos.length) return;
      index = ((i % photos.length) + photos.length) % photos.length;
      const p = photos[index];
      img.width = p.w || 1200;
      img.height = p.h || 1200;
      img.src = p.src;
      img.alt = '';
      countEl.textContent = pad2(index + 1) + ' / ' + pad2(photos.length);
    }

    function hideFly() {
      if (landingTimer) { clearTimeout(landingTimer); landingTimer = 0; }
      if (flyAnim) {
        try { flyAnim.cancel(); } catch (e) { /* ignore */ }
        flyAnim = null;
      }
      flyCard.classList.remove('is-flying');
      flyCard.style.transform = '';
    }

    function finishLanding() {
      viewer.classList.remove('is-landing');
      hideFly();
    }

    function restoreFocus() {
      if (lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
      lastFocus = null;
    }

    function open(i, sourceEl) {
      if (isOpen || !photos.length) return;
      isOpen = true;
      closing = false;
      pointer = null;
      lastFocus = document.activeElement;
      hideFly();
      setPhoto(i);
      viewer.classList.add('is-open');
      viewer.setAttribute('aria-hidden', 'false');
      if (opts.onOpen) opts.onOpen(index);

      // 先量出大图卡片的最终位置（此时卡片被 is-landing 隐藏，但布局已确定）
      const finalRect = card.getBoundingClientRect();
      const srcRect = sourceEl && sourceEl.getBoundingClientRect ? sourceEl.getBoundingClientRect() : null;
      const canFly = !reduceMotion &&
        srcRect && srcRect.width > 0 && srcRect.height > 0 &&
        finalRect.width > 0 && finalRect.height > 0 &&
        typeof flyCard.animate === 'function';

      if (canFly) {
        viewer.classList.add('is-landing');
        // 飞行阶段用已经加载好的缩略图，落位后交给大图，避免飞行中空白
        flyImg.src = photos[index].thumb || photos[index].src;
        flyImg.alt = '';
        flyCard.style.width = finalRect.width + 'px';
        flyCard.style.height = finalRect.height + 'px';
        const sx = srcRect.width / finalRect.width;
        const sy = srcRect.height / finalRect.height;
        const startT = 'translate(' + srcRect.left + 'px,' + srcRect.top + 'px) scale(' + sx + ',' + sy + ')';
        const endT = 'translate(' + finalRect.left + 'px,' + finalRect.top + 'px) scale(1,1)';
        flyCard.style.transform = startT;
        flyCard.classList.add('is-flying');
        void flyCard.offsetWidth; // 让起始帧先生效
        const anim = flyCard.animate(
          [{ transform: startT }, { transform: endT }],
          { duration: 560, easing: 'cubic-bezier(.2,.85,.25,1)', fill: 'forwards' }
        );
        flyAnim = anim;
        let landed = false;
        const land = () => {
          if (landed || flyAnim !== anim) return;
          landed = true;
          finishLanding();
        };
        if (anim.finished && anim.finished.then) anim.finished.then(land).catch(land);
        else land();
        landingTimer = setTimeout(land, 900); // 兜底
      } else {
        viewer.classList.remove('is-landing');
      }

      requestAnimationFrame(() => {
        try { closeBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      });
    }

    function close() {
      if (!isOpen || closing) return;

      // 还在飞行途中就关闭：直接收起，不做退出缩放
      if (isLanding()) {
        hideFly();
        viewer.classList.remove('is-landing', 'is-open', 'is-closing');
        viewer.setAttribute('aria-hidden', 'true');
        isOpen = false;
        closing = false;
        pointer = null;
        if (opts.onClose) opts.onClose(index);
        restoreFocus();
        return;
      }

      closing = true;
      pointer = null;
      // 让背景淡出，但保持大图层可见，直到卡片退出动画结束
      viewer.classList.add('is-closing');
      viewer.classList.remove('is-open');
      const finish = () => {
        if (!closing) return;
        closing = false;
        isOpen = false;
        viewer.classList.remove('is-closing', 'is-landing');
        viewer.setAttribute('aria-hidden', 'true');
        if (opts.onClose) opts.onClose(index);
        restoreFocus();
      };
      if (typeof card.animate === 'function') {
        const anim = card.animate(
          [
            { opacity: 1, transform: 'scale(1)' },
            { opacity: 0, transform: 'scale(.9)' }
          ],
          { duration: 200, easing: 'ease-in', fill: 'forwards' }
        );
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          // 取消 fill:forwards 的动画，避免下次打开时残留
          try { anim.cancel(); } catch (e) { /* ignore */ }
          finish();
        };
        if (anim.finished && anim.finished.then) anim.finished.then(done).catch(done);
        else done();
      } else {
        finish();
      }
    }

    function nav(dir) {
      if (!isOpen || closing || isLanding() || photos.length < 2) return;
      setPhoto(index + dir);
      if (typeof card.animate === 'function') {
        card.animate(
          [
            { opacity: 0.35, transform: 'scale(.965)' },
            { opacity: 1, transform: 'scale(1)' }
          ],
          { duration: 240, easing: 'ease-out' }
        );
      }
    }

    function markSuppress() {
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressClick = false; }, 400);
    }

    closeBtn.addEventListener('click', close);
    prevBtn.addEventListener('click', () => nav(-1));
    nextBtn.addEventListener('click', () => nav(1));

    backdrop.addEventListener('click', () => {
      if (suppressClick) return;
      close();
    });

    // 只在打开状态响应键盘；舞台上的拖动等不受影响
    window.addEventListener('keydown', (e) => {
      if (!isOpen) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); nav(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nav(1); }
    });

    // 触摸 / 鼠标滑动：左右切图，下滑关闭
    viewer.addEventListener('pointerdown', (e) => {
      if (!isOpen || closing || isLanding()) return;
      if (e.target && e.target.closest && e.target.closest('button')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    });

    viewer.addEventListener('pointerup', (e) => {
      if (!pointer || e.pointerId !== pointer.id) return;
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      pointer = null;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        markSuppress();
        nav(dx < 0 ? 1 : -1);
      } else if (dy > 72 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        markSuppress();
        close();
      }
    });

    viewer.addEventListener('pointercancel', () => { pointer = null; });

    // 桌面点击图片本身不关闭；点击背景关闭由 backdrop 处理
    card.addEventListener('click', (e) => e.stopPropagation());

    return {
      open,
      close,
      isOpen: () => isOpen,
      getIndex: () => index,
      isLanding
    };
  };
})();
