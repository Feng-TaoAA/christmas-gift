/* 暗号页：年 / 月 / 日 三个滚轮，选对「我们认识的那一天」才解锁 */
(function () {
  'use strict';

  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  CH.createGate = function createGate(opts) {
    const cfg = window.CHRISTMAS_CONFIG;
    const gateEl = document.getElementById('gate');
    const wheelsRoot = document.getElementById('wheels');
    const hintEl = document.getElementById('gateHint');
    const confirmBtn = document.getElementById('gateConfirm');

    const target = cfg.unlock;
    const start = cfg.wheelStart;
    const years = [];
    for (let y = cfg.wheelYears[0]; y <= cfg.wheelYears[1]; y++) years.push(y);

    const selected = {
      year: clamp(start.year, years[0], years[years.length - 1]),
      month: clamp(start.month, 1, 12),
      day: clamp(start.day, 1, 31)
    };

    const wheels = {};
    let locked = false;
    let hintTimer = 0;
    let resizeTimer = 0;

    // 把某一项滚到滚轮正中间（用实际元素位置，避免不同屏幕下取整偏差）
    function alignWheel(wheel, idx, smooth) {
      const el = wheel.el;
      const item = wheel.items[idx];
      if (!item) return;
      const er = el.getBoundingClientRect();
      const ir = item.getBoundingClientRect();
      if (!er.height) return;
      const top = el.scrollTop + (ir.top + ir.height / 2 - (er.top + er.height / 2));
      if (smooth && typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' });
      else el.scrollTop = top;
    }

    // 当前滚轮正中间是哪一项
    function nearestIndex(wheel) {
      const el = wheel.el;
      const er = el.getBoundingClientRect();
      const cy = er.top + er.height / 2;
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < wheel.items.length; i++) {
        const r = wheel.items[i].getBoundingClientRect();
        const d = Math.abs(r.top + r.height / 2 - cy);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    }

    function buildWheel(key, label, values, formatter) {
      const col = document.createElement('div');
      col.className = 'wheel-col';

      const el = document.createElement('div');
      el.className = 'wheel';
      el.dataset.key = key;
      el.setAttribute('role', 'listbox');
      el.setAttribute('aria-label', label);
      el.tabIndex = 0;

      const items = [];
      values.forEach((value, i) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'wheel-item';
        item.setAttribute('role', 'option');
        item.dataset.value = String(value);
        item.dataset.index = String(i);
        item.textContent = formatter ? formatter(value) : String(value);
        item.addEventListener('click', () => {
          alignWheel(wheel, i, true);
        });
        el.appendChild(item);
        items.push(item);
      });

      const labelEl = document.createElement('span');
      labelEl.className = 'wheel-label';
      labelEl.textContent = label;

      col.appendChild(el);
      col.appendChild(labelEl);
      wheelsRoot.appendChild(col);

      const wheel = { key, el, items, values, labelEl, activeIndex: -1 };

      el.addEventListener('scroll', () => {
        if (wheel._raf) return;
        wheel._raf = requestAnimationFrame(() => {
          wheel._raf = 0;
          syncFromScroll(wheel);
        });
      }, { passive: true });

      // 鼠标滚轮 / 键盘（桌面端调日期更顺手）
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const idx = clamp((wheel.activeIndex < 0 ? 0 : wheel.activeIndex) + (e.key === 'ArrowDown' ? 1 : -1), 0, wheel.values.length - 1);
        alignWheel(wheel, idx, true);
      });

      wheels[key] = wheel;
      return wheel;
    }

    function setActive(wheel, idx) {
      if (wheel.activeIndex === idx) return;
      wheel.activeIndex = idx;
      wheel.items.forEach((item, i) => {
        const on = i === idx;
        item.classList.toggle('is-active', on);
        item.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      selected[wheel.key] = wheel.values[idx];
    }

    function syncFromScroll(wheel) {
      const idx = clamp(nearestIndex(wheel), 0, wheel.values.length - 1);
      const before = selected[wheel.key];
      setActive(wheel, idx);
      if (before !== selected[wheel.key] && wheel.key !== 'day') refreshDays();
    }

    function refreshDays() {
      const wheel = wheels.day;
      const count = daysInMonth(selected.year, selected.month);
      if (wheel.values.length === count) return;
      if (selected.day > count) selected.day = count;
      wheel.values = [];
      for (let d = 1; d <= count; d++) wheel.values.push(d);
      wheel.el.innerHTML = '';
      wheel.items = [];
      wheel.activeIndex = -1;
      wheel.values.forEach((value, i) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'wheel-item';
        item.setAttribute('role', 'option');
        item.dataset.value = String(value);
        item.dataset.index = String(i);
        item.textContent = pad2(value);
        item.addEventListener('click', () => {
          alignWheel(wheel, i, true);
        });
        wheel.el.appendChild(item);
        wheel.items.push(item);
      });
      const idx = clamp(selected.day - 1, 0, count - 1);
      // 重建后先定位，再点亮，避免月份切换时选中值被“弹回去”
      setActive(wheel, idx);
      alignWheel(wheel, idx, false);
    }

    function alignAll() {
      ['year', 'month', 'day'].forEach((key) => {
        const wheel = wheels[key];
        const idx = wheel.values.indexOf(selected[key]);
        if (idx >= 0) {
          wheel.activeIndex = idx;
          wheel.items.forEach((item, i) => {
            const on = i === idx;
            item.classList.toggle('is-active', on);
            item.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          alignWheel(wheel, idx, false);
        }
      });
      // 对齐后兜底同步一次（某些浏览器不派发 scroll 事件）
      requestAnimationFrame(() => {
        ['year', 'month', 'day'].forEach((key) => syncFromScroll(wheels[key]));
      });
    }

    // 初始状态：默认轮子停在 wheelStart（不是答案）
    selected.day = clamp(selected.day, 1, daysInMonth(selected.year, selected.month));

    buildWheel('year', '年', years, String);
    buildWheel('month', '月', Array.from({ length: 12 }, (_, i) => i + 1), pad2);
    buildWheel('day', '日', Array.from({ length: daysInMonth(selected.year, selected.month) }, (_, i) => i + 1), pad2);

    // 首屏定位（等一帧，拿到真实行高）
    requestAnimationFrame(() => {
      alignAll();
    });

    // 窗口 / 方向变化时重新量行高并吸附
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        requestAnimationFrame(alignAll);
      }, 80);
    }
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

    function attemptUnlock() {
      if (locked) return;
      const ok = selected.year === target.year && selected.month === target.month && selected.day === target.day;
      if (ok) {
        locked = true;
        confirmBtn.disabled = true;
        hintEl.textContent = '';
        try { sessionStorage.setItem('ct_unlocked', '1'); } catch (e) { /* 隐私模式下忽略 */ }
        gateEl.classList.add('is-leaving');
        gateEl.setAttribute('aria-hidden', 'true');
        setTimeout(() => {
          gateEl.classList.add('is-gone');
          if (opts && typeof opts.onUnlock === 'function') opts.onUnlock();
        }, 520);
        return;
      }

      hintEl.textContent = '再想想～';
      wheelsRoot.classList.remove('shake');
      // 强制回流以重启动画
      void wheelsRoot.offsetWidth;
      wheelsRoot.classList.add('shake');
      setTimeout(() => wheelsRoot.classList.remove('shake'), 480);
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => {
        if (!locked) hintEl.textContent = '';
      }, 2200);
    }

    confirmBtn.addEventListener('click', attemptUnlock);
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || locked) return;
      if (gateEl.classList.contains('is-gone')) return;
      const ae = document.activeElement;
      if (ae && (ae.classList.contains('wheel-item') || ae.classList.contains('wheel'))) {
        if (ae.classList.contains('wheel-item')) return;
      }
      attemptUnlock();
    });

    // 给自动化测试/调试用的只读入口
    return {
      getValues() { return { ...selected }; },
      getWheel(key) { return wheels[key]; },
      attemptUnlock
    };
  };
})();
