/* 入口：暗号 → 礼盒 → 开场 → 主场景；音乐、照片点击、窗口变化 */
(function () {
  'use strict';

  const CH = window.CHRISTMAS;
  const cfg = window.CHRISTMAS_CONFIG;

  const gateEl = document.getElementById('gate');
  const stageUi = document.getElementById('stage-ui');
  const hud = document.getElementById('hud');
  const hudHint = hud ? hud.querySelector('.hud-hint') : null;
  const envBtn = document.getElementById('envBtn');
  const memoryBtn = document.getElementById('memoryBtn');
  const memoryBtnLabel = document.getElementById('memoryBtnLabel');
  const backTreeBtn = document.getElementById('backTreeBtn');
  const bgm = document.getElementById('bgm');
  const safeProbe = document.getElementById('safe-probe');

  let unlockedAtLoad = false;
  try { unlockedAtLoad = sessionStorage.getItem('ct_unlocked') === '1'; } catch (e) { /* ignore */ }

  let scene = null;
  let viewer = null;
  let gate = null;
  let gallery = null;
  let starMap = null;
  let letterPage = null;
  let envelope = null;
  let chapter = null; // null | 'star' | 'letter'
  let entered = false;
  let boxOpened = false;
  let musicStarted = false;
  let photosPreloaded = false;

  // 解锁后就把大图悄悄下好：照片飞入大图时不会空白，点开也不用等
  function preloadPhotos() {
    if (photosPreloaded) return;
    photosPreloaded = true;
    cfg.photos.forEach(function (p) {
      const im = new Image();
      im.src = p.src;
    });
  }

  // ---------- 音乐：点火漆拆信的那一下正好是 iOS 允许播放音频的手势 ----------
  function startMusic() {
    if (musicStarted) return;
    musicStarted = true;
    // 各步骤分开 try：iOS 上 volume 是只读也不该影响 play()
    try { bgm.currentTime = 0; } catch (e) { /* ignore */ }
    try { bgm.volume = 0.8; } catch (e) { /* iOS 忽略音量设置 */ }
    try {
      const p = bgm.play();
      if (p && typeof p.catch === 'function') p.catch(function () { /* 被系统拦截就静默，不影响画面 */ });
    } catch (e) { /* ignore */ }
  }

  function resumeMusicIfNeeded() {
    if (!musicStarted || !boxOpened || bgm.ended) return;
    if (bgm.paused) {
      try {
        const p = bgm.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (e) { /* ignore */ }
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) resumeMusicIfNeeded();
  });

  // 先把唯一一次锁屏状态处理掉，再决定是否创建暗号页
  function enterStage() {
    if (entered) return;
    entered = true;
    scene.unlock();
    if (envelope) envelope.show();
    stageUi.classList.add('is-active');
    preloadPhotos();
  }

  // ---------- 初始化 ----------
  viewer = CH.createViewer({
    photos: cfg.photos,
    onOpen: function () {
      if (scene) scene.setInteractiveLock(true);
      if (gallery) gallery.setViewerOpen(true);
    },
    onClose: function () {
      if (scene) scene.setInteractiveLock(false);
      if (gallery) gallery.setViewerOpen(false);
    }
  });

  scene = new CH.Scene({
    photos: cfg.photos,
    onLineStart: function () {
      if (envelope) envelope.finish();
    },
    onReady: function () {
      hud.classList.add('is-shown');
      if (memoryBtn) memoryBtn.classList.add('is-visible');
      if (gallery) gallery.hide();
      if (envelope) envelope.finish();
      chapter = null;
      syncTreeUi();
      preloadPhotos();
    }
  });

  // 独立的 3D 环形相册层：只在 scatter 态显示，不参与树体粒子
  gallery = CH.createGallery({
    photos: cfg.photos,
    onOpen: function (idx, el) {
      viewer.open(idx, el);
      resumeMusicIfNeeded();
    }
  });

  // 时间星图与最后一封信（独立章节层；不新建路由，音乐继续）
  starMap = CH.createStarMap({
    nodes: cfg.timeNodes || [],
    onBackGallery: function () { closeStarToGallery(); },
    onLetter: function () { openLetterFromStar(); }
  });
  letterPage = CH.createLetter({
    letter: cfg.letter || {},
    onBackTree: function () { backToTreeFromLetter(); }
  });
  // 火漆信封开场：拆信动画由 CSS 负责，碎屑/星尘光流由 envelope.js 少量 canvas 粒子负责
  envelope = CH.createEnvelope({
    getAnchor: function () {
      return scene && scene.getLineIntroAnchor ? scene.getLineIntroAnchor() : null;
    }
  });

  function syncTreeUi() {
    if (memoryBtnLabel) memoryBtnLabel.textContent = '展开我们的故事';
    if (memoryBtn) memoryBtn.setAttribute('aria-label', '展开我们的故事');
    if (hudHint) hudHint.textContent = '拖动旋转';
    if (backTreeBtn) backTreeBtn.classList.remove('is-visible');
  }
  function syncScatterUi() {
    if (memoryBtnLabel) memoryBtnLabel.textContent = '我们的星图';
    if (memoryBtn) memoryBtn.setAttribute('aria-label', '我们的星图');
    if (hudHint) hudHint.textContent = '拖动旋转星环 · 轻点照片';
    if (backTreeBtn) backTreeBtn.classList.add('is-visible');
  }
  function openStarPage() {
    if (!starMap || !scene || scene.view !== 'scatter' || scene.scatterT < 0.92) return;
    chapter = 'star';
    if (backTreeBtn) backTreeBtn.classList.remove('is-visible');
    gallery.hide();
    document.body.classList.add('chapter-open');
    if (scene.setSuspended) scene.setSuspended(true);
    starMap.open();
  }
  function closeStarToGallery() {
    if (!starMap || chapter !== 'star') return;
    starMap.close();
    chapter = null;
    document.body.classList.remove('chapter-open');
    if (scene.setSuspended) scene.setSuspended(false);
    gallery.show();
    syncScatterUi();
  }
  function openLetterFromStar() {
    if (!letterPage || !starMap) return;
    chapter = 'letter';
    starMap.close();
    letterPage.open();
  }
  function backToTreeFromLetter() {
    if (letterPage) letterPage.close();
    if (starMap) starMap.close();
    chapter = null;
    document.body.classList.remove('chapter-open');
    if (scene.setSuspended) scene.setSuspended(false);
    gallery.hide();
    if (scene.setView) scene.setView('tree');
    syncTreeUi();
  }

  // 火漆信封：点击整个信封 → 同步启动音乐 → 拆信动画 → 星尘接成树的画线起点
  if (envBtn) {
    envBtn.addEventListener('click', function () {
      if (boxOpened) return;
      if (!scene || scene.phase !== 'idle') return;
      boxOpened = true;
      startMusic();                 // 点击手势同帧启动音乐，iOS/微信可正常播放
      if (envelope) envelope.open();
      scene.openBox();              // opening 约 1 秒，随后进入 line；onLineStart 会销毁信封层
    });
  }

  // 主按钮：树态 → scatter；scatter → 时间星图
  if (memoryBtn) {
    memoryBtn.addEventListener('click', function () {
      if (!scene || scene.phase !== 'ready') return;
      if (scene.view === 'tree') {
        if (scene.scatterT > 0.08) return;
        if (!scene.setView('scatter')) return;
        if (chapter) return;
        syncScatterUi();
        gallery.show();
      } else {
        if (scene.scatterT < 0.92) return;
        openStarPage();
      }
    });
  }
  // 散开态的次要按钮：回到圣诞树
  if (backTreeBtn) {
    backTreeBtn.addEventListener('click', function () {
      if (!scene || chapter || scene.view !== 'scatter') return;
      if (!scene.setView('tree')) return;
      gallery.hide();
      syncTreeUi();
    });
  }

  // ---------- 视口与尺寸 ----------
  function safeInsets() {
    if (!safeProbe) return { top: 0, bottom: 0 };
    const cs = getComputedStyle(safeProbe);
    return {
      top: parseFloat(cs.paddingTop) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0
    };
  }

  function resizeScene() {
    const vv = window.visualViewport;
    const w = Math.round((vv && vv.width) || window.innerWidth);
    const h = Math.round((vv && vv.height) || window.innerHeight);
    const safe = safeInsets();
    scene.resize(w, h, safe.top, safe.bottom);
  }

  let resizeRaf = 0;
  function onViewportChange() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(function () {
      resizeRaf = 0;
      resizeScene();
    });
  }
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', function () {
    setTimeout(onViewportChange, 140);
    setTimeout(onViewportChange, 420);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onViewportChange);
    window.visualViewport.addEventListener('scroll', onViewportChange);
  }
  window.addEventListener('load', resizeScene);
  resizeScene();

  // ---------- 暗号页 ----------
  if (unlockedAtLoad) {
    gateEl.classList.add('is-gone');
    gateEl.setAttribute('aria-hidden', 'true');
    enterStage();
  } else {
    gate = CH.createGate({ onUnlock: enterStage });
  }

  // 调试入口（只读；自动化测试用）
  window.__CHRISTMAS__ = {
    scene: scene,
    viewer: viewer,
    gate: gate,
    gallery: gallery,
    starMap: starMap,
    letterPage: letterPage,
    envelope: envelope,
    getState: function () {
      return {
        entered: entered,
        boxOpened: boxOpened,
        envelope: envelope ? envelope.getState() : null,
        musicStarted: musicStarted,
        musicPaused: bgm.paused,
        musicTime: +bgm.currentTime.toFixed(2),
        gateValues: gate ? gate.getValues() : null,
        chapter: chapter,
        scene: scene.getSnapshot()
      };
    }
  };
})();
