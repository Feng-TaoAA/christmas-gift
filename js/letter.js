/* 最后一页：信封 + 信纸
   信的内容来自 config.js 的 letter，点击信封拆开，点击「回到圣诞树」由 main 接管。 */
(function () {
  'use strict';
  const CH = (window.CHRISTMAS = window.CHRISTMAS || {});

  CH.createLetter = function createLetter(opts) {
    const conf = opts.letter || {};
    const pageEl = document.getElementById('letterPage');
    const envelope = document.getElementById('letterEnvelope');
    const paper = document.getElementById('letterPaper');
    const bodyEl = document.getElementById('letterBody');
    const greetingEl = document.getElementById('letterGreeting');
    const closingEl = document.getElementById('letterClosing');
    const signEl = document.getElementById('letterSign');
    const toEl = document.getElementById('letterTo');
    const treeBtn = document.getElementById('letterTreeBtn');
    let openFlag = false;
    let revealed = false;

    // 只按原文里已有的句子/停顿位置分段：逐段拼接后与原文完全一致，不增删改任何字符
    function splitBody(body, breaks) {
      const text = String(body || '');
      if (!text) return [];
      if (!Array.isArray(breaks) || !breaks.length) return [text];
      const parts = [];
      let pos = 0;
      for (const marker of breaks) {
        const idx = text.indexOf(marker, pos);
        if (idx === -1) continue;
        const end = idx + marker.length;
        parts.push(text.slice(pos, end));
        pos = end;
      }
      if (pos < text.length) parts.push(text.slice(pos));
      return parts;
    }

    const paras = Array.isArray(conf.paragraphs) ? conf.paragraphs.slice() : splitBody(conf.body, conf.breaks);
    if (toEl) toEl.textContent = 'To ' + (conf.to || '亲爱的你');
    if (greetingEl) {
      if (conf.greeting) greetingEl.textContent = conf.greeting;
      else greetingEl.style.display = 'none';
    }
    if (bodyEl) {
      bodyEl.innerHTML = '';
      paras.forEach((text, i) => {
        const p = document.createElement('p');
        p.className = 'lp-p';
        p.textContent = text;
        p.style.animationDelay = (0.12 + i * 0.10) + 's';
        bodyEl.appendChild(p);
      });
    }
    if (closingEl) {
      if (conf.closing) closingEl.textContent = conf.closing;
      else closingEl.style.display = 'none';
    }
    if (signEl) {
      if (conf.signature || conf.date) {
        signEl.innerHTML = '';
        if (conf.signature) {
          const name = document.createElement('span');
          name.className = 'lp-sign-name';
          name.textContent = conf.signature;
          signEl.appendChild(name);
        }
        if (conf.date) {
          const d = document.createElement('span');
          d.className = 'lp-sign-date';
          d.textContent = conf.date;
          signEl.appendChild(d);
        }
      } else {
        signEl.style.display = 'none';
      }
    }

    function reveal() {
      if (!openFlag || revealed) return;
      revealed = true;
      pageEl.classList.add('is-opened');
      envelope.setAttribute('aria-expanded', 'true');
      if (paper) paper.setAttribute('aria-hidden', 'false');
    }
    function reset() {
      revealed = false;
      pageEl.classList.remove('is-opened');
      envelope.setAttribute('aria-expanded', 'false');
      if (paper) paper.setAttribute('aria-hidden', 'true');
    }

    if (envelope) {
      envelope.addEventListener('click', reveal);
      envelope.setAttribute('aria-expanded', 'false');
    }
    if (treeBtn) {
      treeBtn.addEventListener('click', () => {
        if (opts.onBackTree) opts.onBackTree();
      });
    }

    return {
      open() {
        if (!pageEl) return;
        reset();
        openFlag = true;
        pageEl.classList.add('is-open');
        pageEl.setAttribute('aria-hidden', 'false');
      },
      close() {
        openFlag = false;
        reset();
        if (pageEl) {
          pageEl.classList.remove('is-open');
          pageEl.setAttribute('aria-hidden', 'true');
        }
      },
      isOpen: () => openFlag,
      isRevealed: () => revealed,
      reveal,
      getState() {
        return {
          open: openFlag, revealed,
          envelopeVisible: envelope ? getComputedStyle(envelope).opacity !== '0' : false,
          paperHidden: paper ? paper.getAttribute('aria-hidden') : null,
          treeBtnVisible: treeBtn ? getComputedStyle(treeBtn).opacity !== '0' : false,
          paragraphs: paras.length,
          bodyLength: paras.join('').length
        };
      }
    };
  };
})();
