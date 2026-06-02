/* ===========================================================
   LongLive-RAG — interactions
   =========================================================== */
(function () {
  'use strict';

  /* ---------- nav background on scroll ---------- */
  const nav = document.getElementById('nav');
  const onScroll = () => {
    if (window.scrollY > 40) nav.classList.add('scrolled');
    else nav.classList.remove('scrolled');
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- reveal on scroll ---------- */
  const revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    revealEls.forEach((el, i) => {
      // small stagger for grouped siblings
      el.style.transitionDelay = (Math.min(i % 4, 3) * 70) + 'ms';
      io.observe(el);
    });
  } else {
    revealEls.forEach((el) => el.classList.add('in'));
  }

  /* ---------- animated counters ---------- */
  const counters = document.querySelectorAll('[data-count]');
  const animateCount = (el) => {
    const target = parseFloat(el.getAttribute('data-count'));
    const dur = 1100;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min((now - start) / dur, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased);
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = target;
    };
    requestAnimationFrame(step);
  };
  if ('IntersectionObserver' in window) {
    const cio = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { animateCount(e.target); cio.unobserve(e.target); }
      });
    }, { threshold: 0.6 });
    counters.forEach((c) => cio.observe(c));
  } else {
    counters.forEach((c) => (c.textContent = c.getAttribute('data-count')));
  }

  /* ---------- scoped video controls (pause / restart / speed per area) ---------- */
  const videoToGroup = new Map();

  const groups = Array.from(document.querySelectorAll('.video-controls')).map((ctrl) => {
    const scope = document.getElementById(ctrl.dataset.scope);
    const videos = scope ? Array.from(scope.querySelectorAll('video')) : [];
    const playBtn = ctrl.querySelector('.vc-play');
    const restartBtn = ctrl.querySelector('.vc-restart');
    const speedOpts = Array.from(ctrl.querySelectorAll('.speed-opt'));
    const state = { videos, speed: 1, paused: true }; // videos start paused by default

    videos.forEach((v) => videoToGroup.set(v, state));

    const syncLabel = () => { if (playBtn) playBtn.textContent = state.paused ? '▶ Play' : '❚❚ Pause'; };
    syncLabel();

    if (playBtn) {
      playBtn.addEventListener('click', () => {
        state.paused = !state.paused;
        state.videos.forEach((v) => (state.paused ? v.pause() : v.play().catch(() => {})));
        syncLabel();
      });
    }
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        state.videos.forEach((v) => { v.currentTime = 0; if (!state.paused) v.play().catch(() => {}); });
      });
    }
    speedOpts.forEach((b) => {
      b.addEventListener('click', () => {
        state.speed = parseFloat(b.dataset.speed);
        state.videos.forEach((v) => { v.playbackRate = state.speed; });
        speedOpts.forEach((o) => o.classList.toggle('active', o === b));
      });
    });
    // keep the chosen rate after any (re)play / loop restart
    state.videos.forEach((v) => v.addEventListener('play', () => { v.playbackRate = state.speed; }));

    return state;
  });

  // sync baseline/ours pairs in the comparison grid (same data-group)
  const pairs = {};
  document.querySelectorAll('.cmp-video').forEach((v) => {
    (pairs[v.dataset.group] = pairs[v.dataset.group] || []).push(v);
  });
  Object.values(pairs).forEach((pair) => {
    if (pair.length < 2) return;
    const [a, b] = pair;
    a.addEventListener('seeked', () => { if (Math.abs(a.currentTime - b.currentTime) > 0.3) b.currentTime = a.currentTime; });
  });

  // play videos only while in view (respecting each group's paused state)
  const allGroupVideos = groups.flatMap((g) => g.videos);
  if ('IntersectionObserver' in window && allGroupVideos.length) {
    const vio = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const g = videoToGroup.get(e.target);
        // play only while in view and not yet finished — a finished video holds its last frame
        if (e.isIntersecting && (!g || !g.paused) && !e.target.ended) e.target.play().catch(() => {});
        else if (!e.isIntersecting) e.target.pause();
      });
    }, { threshold: 0.2 });
    allGroupVideos.forEach((v) => vio.observe(v));
  }

  /* ---------- generation-length tabs ---------- */
  const lenTabs = document.querySelectorAll('.len-tab');
  const lenBodies = document.querySelectorAll('.len-body');
  lenTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const len = tab.dataset.len;
      lenTabs.forEach((t) => t.classList.toggle('active', t === tab));
      lenBodies.forEach((b) => { b.hidden = b.dataset.len !== len; });
    });
  });

  /* ---------- copy bibtex ---------- */
  const copyBtn = document.getElementById('copyBib');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const text = document.getElementById('bibContent').innerText;
      try {
        await navigator.clipboard.writeText(text);
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); document.body.removeChild(ta);
      }
      copyBtn.textContent = 'Copied!';
      copyBtn.classList.add('copied');
      setTimeout(() => { copyBtn.textContent = 'Copy'; copyBtn.classList.remove('copied'); }, 1800);
    });
  }

  /* ---------- animated lattice / retrieval graph background ---------- */
  const canvas = document.getElementById('lattice');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (canvas && !reduceMotion) {
    const ctx = canvas.getContext('2d');
    let w, h, dpr, nodes = [];
    const NODE_COUNT = () => Math.min(70, Math.floor((w * h) / 22000));

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initNodes();
    };

    function initNodes() {
      nodes = [];
      const n = NODE_COUNT();
      for (let i = 0; i < n; i++) {
        nodes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.25,
          vy: (Math.random() - 0.5) * 0.25,
          r: Math.random() * 1.6 + 0.6,
        });
      }
    }

    const MAX_DIST = 150;
    function draw() {
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        a.x += a.vx; a.y += a.vy;
        if (a.x < 0 || a.x > w) a.vx *= -1;
        if (a.y < 0 || a.y > h) a.vy *= -1;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x, dy = a.y - b.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < MAX_DIST) {
            const o = (1 - dist / MAX_DIST) * 0.22;
            ctx.strokeStyle = 'rgba(45,150,230,' + o + ')';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(110,200,235,0.5)';
        ctx.fill();
      }
      requestAnimationFrame(draw);
    }

    window.addEventListener('resize', resize);
    resize();
    draw();
  }
})();
