/* ==========================================================================
   CIPHER TOUR — the first-run walkthrough. A step spotlights an element (or
   none, for a centred card) and explains it; Back, Next and Skip move through
   them, as do the arrow keys, Enter and Esc. Shown once, the first time the
   vault opens; Settings → Help plays it again.
   ========================================================================== */

const Tour = (() => {
  const DONE_KEY = 'cipher.tourDone';
  const PAD = 6;
  let active = null;

  // steps: [{ target?: selector or () => element, icon, title, text | html, before?: () => void }]
  // Resolves when the tour is finished or skipped.
  function start(steps) {
    if (active) active.finish();
    return new Promise(resolve => {
      let i = 0;
      const root = document.createElement('div');
      root.className = 'tour';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', 'Cipher tour');
      root.innerHTML = `
        <div class="tour-block"></div>
        <div class="tour-spot" hidden></div>
        <div class="tour-card">
          <div class="tour-ic"></div>
          <div class="tour-step"></div>
          <h3 class="tour-title"></h3>
          <div class="tour-text"></div>
          <div class="tour-foot">
            <button type="button" class="tour-skip" data-skip>Skip tour</button>
            <span class="tour-dots"></span>
            <button type="button" class="btn btn-ghost btn-sm" data-back>Back</button>
            <button type="button" class="btn btn-primary btn-sm" data-next>Next</button>
          </div>
        </div>`;
      const spot = root.querySelector('.tour-spot');
      const card = root.querySelector('.tour-card');
      document.body.appendChild(root);

      function targetOf(step) {
        if (!step.target) return null;
        const el = typeof step.target === 'function' ? step.target() : document.querySelector(step.target);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.width && r.height ? el : null;
      }

      function place() {
        const el = targetOf(steps[i]);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const w = Math.min(380, vw - 24);
        card.style.width = `${w}px`;
        if (!el) {
          spot.hidden = true;
          card.classList.add('centred');
          card.style.left = `${(vw - w) / 2}px`;
          card.style.top = `${Math.max(12, (vh - card.offsetHeight) / 2)}px`;
          return;
        }
        card.classList.remove('centred');
        const r = el.getBoundingClientRect();
        // Keep the spotlight on screen for tall targets such as the login list
        const top = Math.max(r.top, 8);
        const bottom = Math.min(r.bottom, vh - 8);
        spot.hidden = false;
        Object.assign(spot.style, {
          left: `${r.left - PAD}px`, top: `${top - PAD}px`,
          width: `${r.width + PAD * 2}px`, height: `${bottom - top + PAD * 2}px`
        });
        // Beside the target if it's on the left edge (the sidebar), else below, above, or beside it
        const h = card.offsetHeight;
        const gap = PAD + 12;
        let cardTop;
        let left;
        if (r.left < 120 && r.right + gap + w <= vw - 12) {
          left = r.right + gap;
          cardTop = r.top + r.height / 2 - h / 2;
        } else if (bottom + gap + h <= vh - 12) {
          cardTop = bottom + gap;
          left = r.left + r.width / 2 - w / 2;
        } else if (top - gap - h >= 12) {
          cardTop = top - gap - h;
          left = r.left + r.width / 2 - w / 2;
        } else {
          cardTop = top + (bottom - top) / 2 - h / 2;
          left = r.left - gap - w >= 12 ? r.left - gap - w : r.right + gap;
        }
        card.style.left = `${Math.max(12, Math.min(vw - w - 12, left))}px`;
        card.style.top = `${Math.max(12, Math.min(vh - h - 12, cardTop))}px`;
      }

      function show() {
        const step = steps[i];
        if (step.before) step.before();
        root.querySelector('.tour-ic').innerHTML = icon(step.icon || 'sparkles');
        root.querySelector('.tour-step').textContent = `${i + 1} of ${steps.length}`;
        root.querySelector('.tour-title').textContent = step.title;
        root.querySelector('.tour-text').innerHTML = step.html || `<p>${esc(step.text)}</p>`;
        root.querySelector('.tour-dots').innerHTML = steps.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
        root.querySelector('[data-back]').hidden = i === 0;
        root.querySelector('[data-next]').textContent = i === steps.length - 1 ? 'Get started' : 'Next';
        root.querySelector('[data-skip]').hidden = i === steps.length - 1;
        // Let the screen settle (a view switch, a render) before measuring
        requestAnimationFrame(() => requestAnimationFrame(place));
      }

      function finish() {
        writePref(DONE_KEY, '1');
        window.removeEventListener('resize', place);
        window.removeEventListener('keydown', onKey, true);
        root.remove();
        active = null;
        resolve();
      }

      function go(d) {
        const n = i + d;
        if (n < 0) return;
        if (n >= steps.length) { finish(); return; }
        i = n;
        show();
      }

      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); }
        else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1); }
        else if (e.key !== 'Tab') { e.stopPropagation(); } // keep the app's shortcuts quiet underneath
      }

      root.querySelector('[data-next]').addEventListener('click', () => go(1));
      root.querySelector('[data-back]').addEventListener('click', () => go(-1));
      root.querySelector('[data-skip]').addEventListener('click', finish);
      window.addEventListener('resize', place);
      window.addEventListener('keydown', onKey, true);
      active = { finish };
      show();
      root.querySelector('[data-next]').focus();
    });
  }

  function isDone() { return readPref(DONE_KEY, '') === '1'; }

  return { start, isDone, isOpen: () => !!active, close: () => { if (active) active.finish(); } };
})();
