/* ============================================================
   Doruk OS — ana betik (v2)
   Açılış örtüsü, sayaç, galeri/lightbox, scrollspy, reveal.
   GSAP yoksa site tam işlevli kalır.
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- yapılandırma ---------------- */

  var SITE = {
    downloadUrl: 'indir.html',
    counterRead: 'https://api.counterapi.dev/v1/doruk-os/downloads',
    counterUp: 'https://api.counterapi.dev/v1/doruk-os/downloads/up',
    /* counterapi v1 410 döndürüyor; sıra abacus (gerçek) → counterapi → taban */
    fallbackRead: 'https://abacus.jasoncameron.dev/get/doruk-os/downloads',
    fallbackUp: 'https://abacus.jasoncameron.dev/hit/doruk-os/downloads',
    counterBase: 10000,
    splashMs: 1550
  };

  var SHOTS = [
    { file: '01-boot.png', title: 'Önyükleme menüsü', desc: 'GRUB’da “Doruk OS 2.1 — Dene veya Kur”; hibrit BIOS + UEFI.' },
    { file: '02-gdm.png', title: 'Giriş ekranı', desc: 'GDM’de Doruk logosu, oturum ve güç seçenekleri.' },
    { file: '03-firstboot.png', fallback: '01-desktop.png', title: 'İlk açılış', desc: 'Doruk OS Karşılama: dil ve saat adımları.' },
    { file: '04-desktop.png', title: 'Masaüstü', desc: 'GNOME 46, stok Yaru teması; özel duvar kâğıdı yok.' },
    { file: '05-magaza.png', title: 'Doruk Mağaza', desc: 'Flathub ve Snap tek arayüzde; arama, kur, kaldır.' },
    { file: '06-terminal.png', title: 'Terminal', desc: 'dorukd, memflowd ve doruk-powerd servislerinin durumu.' },
    { file: '07-doruk-info.png', title: 'Hakkında', desc: 'Sürüm, taban ve sistem bilgisi tek ekranda.' }
  ];

  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = motionQuery.matches;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function formatCount(n) {
    try { return new Intl.NumberFormat('tr-TR').format(n); }
    catch (e) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  }

  function isReduced() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  /* ---------------- gezinme ---------------- */

  function initNav() {
    var nav = $('.nav');
    var toggle = $('.nav-toggle');
    var links = $('#navLinks') || $('.nav__links');

    if (nav) {
      var onScroll = function () { nav.classList.toggle('is-scrolled', window.scrollY > 8); };
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
    }

    if (!toggle || !links) return;

    var setOpen = function (open) {
      links.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
    };

    toggle.addEventListener('click', function () {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });

    $$('a', links).forEach(function (a) {
      a.addEventListener('click', function () { setOpen(false); });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });

    document.addEventListener('click', function (e) {
      if (!links.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
    });
  }

  /* ---------------- aktif bölüm (scrollspy) ---------------- */

  function initScrollSpy() {
    var links = $$('.nav__links a[href^="#"]').filter(function (a) {
      return !a.classList.contains('btn') && a.getAttribute('href').length > 1;
    });
    if (!links.length || !('IntersectionObserver' in window)) return;

    var pairs = [];
    links.forEach(function (a) {
      var el = document.getElementById(a.getAttribute('href').slice(1));
      if (el) pairs.push({ link: a, el: el });
    });
    if (!pairs.length) return;

    var setActive = function (id) {
      pairs.forEach(function (p) {
        var on = p.el.id === id;
        p.link.classList.toggle('is-active', on);
        if (on) p.link.setAttribute('aria-current', 'true');
        else p.link.removeAttribute('aria-current');
      });
    };

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) setActive(entry.target.id);
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });

    pairs.forEach(function (p) { io.observe(p.el); });

    pairs.forEach(function (p) {
      p.link.addEventListener('click', function () { setActive(p.el.id); });
    });
  }

  /* ---------------- sayaç ---------------- */

  var counterState = { value: SITE.counterBase, els: [], live: false };

  function paintCounter(animate) {
    if (!counterState.els.length) return;
    var target = counterState.value;

    var writeAll = function (val) {
      var txt = formatCount(Math.round(val)) + '+';
      counterState.els.forEach(function (el) { el.textContent = txt; });
    };

    if (!animate || isReduced() || !window.gsap) {
      writeAll(target);
    } else {
      var obj = { v: Math.round(target * 0.9) };
      window.gsap.to(obj, {
        v: target,
        duration: 1.6,
        ease: 'power2.out',
        delay: 0.15,
        onUpdate: function () { writeAll(obj.v); },
        onComplete: function () { writeAll(target); }
      });
    }

    $$('.counter-badge').forEach(function (wrap) {
      wrap.setAttribute('title', liveTitle());
    });
  }

  function liveTitle() {
    return counterState.live ? 'Canlı sayaç — hedef 10.000+' : 'Taban değer: 10.000+';
  }

  function fetchJson(url, ms) {
    return new Promise(function (resolve, reject) {
      if (!window.fetch) { reject(new Error('fetch yok')); return; }
      var ctrl = window.AbortController ? new AbortController() : null;
      var done = false;
      var timer = window.setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl) ctrl.abort();
        reject(new Error('zaman aşımı'));
      }, ms || 3500);

      fetch(url + (url.indexOf('?') === -1 ? '?' : '&') + 't=' + Date.now(), {
        signal: ctrl ? ctrl.signal : undefined,
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          resolve(data);
        })
        .catch(function (err) {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          reject(err);
        });
    });
  }

  function pickCount(data) {
    var n = Number(data && (data.count !== undefined ? data.count : data.value));
    if (!isFinite(n) || n < 0) throw new Error('geçersiz sayaç');
    return Math.max(SITE.counterBase, n);
  }

  function readCounter() {
    counterState.els = $$('.counter-badge__num');
    if (!counterState.els.length || !window.fetch) { paintCounter(false); return; }

    fetchJson(SITE.fallbackRead, 3000)
      .then(pickCount)
      .catch(function () { return fetchJson(SITE.counterRead, 3000).then(pickCount); })
      .then(function (value) {
        counterState.live = true;
        counterState.value = value;
        paintCounter(true);
      })
      .catch(function () {
        counterState.live = false;
        counterState.value = SITE.counterBase;
        paintCounter(true);
      });
  }

  function initDownload() {
    readCounter();

    $$('[data-download]').forEach(function (btn) {
      if (SITE.downloadUrl) {
        btn.setAttribute('href', SITE.downloadUrl);
        btn.setAttribute('rel', 'noopener');
      }
      btn.addEventListener('click', bumpCounter);
    });
  }

  function bumpCounter() {
    var KEY = 'doruk-counted';
    try {
      if (sessionStorage.getItem(KEY) === '1') return;
      sessionStorage.setItem(KEY, '1');
    } catch (e) { /* gizli mod */ }

    if (!window.fetch) return;

    fetchJson(SITE.fallbackUp, 3000)
      .catch(function () { return fetchJson(SITE.counterUp, 3000); })
      .then(function (data) {
        var n = Number(data && (data.count !== undefined ? data.count : data.value));
        if (!isFinite(n)) return;
        counterState.live = true;
        counterState.value = Math.max(SITE.counterBase, n);
        paintCounter(true);
      })
      .catch(function () { /* sessiz: taban kalır */ });
  }

  /* ---------------- açılış örtüsü ---------------- */

  function runSplash(done) {
    var splash = $('#splash');
    var skip = $('#splashSkip');
    var finished = false;

    var finish = function () {
      if (finished) return;
      finished = true;
      window.__dorukSplashDone = true;

      if (splash) {
        splash.classList.add('is-done');
        splash.setAttribute('aria-hidden', 'true');
        window.setTimeout(function () { splash.style.display = 'none'; }, 520);
      }
      document.documentElement.classList.remove('is-splashing');
      ['main', 'siteNav'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el && el.hasAttribute('inert')) el.removeAttribute('inert');
      });
      done();
    };

    if (!splash) { finish(); return; }

    /* Klavye ile atlama */
    document.addEventListener('keydown', function (e) {
      if (!finished && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) finish();
    });
    if (skip) skip.addEventListener('click', finish);

    if (isReduced()) { finish(); return; }

    if (!window.gsap) {
      if (splash) splash.classList.add('splash--static');
      window.setTimeout(finish, 1200);
      return;
    }

    var gsap = window.gsap;
    var tri = $('.splash__tri');
    var len = 0;
    try { len = tri.getTotalLength(); } catch (e) { len = 240; }

    gsap.set(tri, { strokeDasharray: len, strokeDashoffset: len });

    var tl = gsap.timeline({ defaults: { ease: 'power2.out' }, onComplete: finish });
    tl.to(tri, { strokeDashoffset: 0, duration: 0.72, ease: 'power2.inOut' }, 0.05)
      .to('.splash__fill', { opacity: 0.9, duration: 0.4 }, 0.42)
      .to('.splash__name', { opacity: 1, y: 0, duration: 0.5 }, 0.5)
      .fromTo('.splash__bar-fill', { scaleX: 0 }, { scaleX: 1, duration: 0.95, ease: 'power1.inOut' }, 0.45)
      .to('.splash__hint', { opacity: 1, duration: 0.3 }, 0.85)
      .to('.splash__inner', { opacity: 0, y: -8, duration: 0.35, ease: 'power2.in' }, 1.12)
      .to(splash, { opacity: 0, duration: 0.4, ease: 'power2.in' }, 1.15);

    if (skip) skip.addEventListener('click', function () { tl.progress(1); });
  }

  /* ---------------- hero parçacıkları ---------------- */

  function initEmbers() {
    if (isReduced() || !window.gsap) return;
    for (var i = 0; i < 14; i++) {
      var e = document.createElement('span');
      e.className = 'ember';
      var size = 1.6 + Math.random() * 2.2;
      e.style.left = (6 + Math.random() * 88) + '%';
      e.style.width = size + 'px';
      e.style.height = size + 'px';
      e.style.animationDuration = (9 + Math.random() * 8) + 's';
      e.style.animationDelay = '-' + (Math.random() * 9) + 's';
      e.style.setProperty('--drift', (Math.random() * 60 - 30).toFixed(0) + 'px');
      e.setAttribute('aria-hidden', 'true');
      document.body.appendChild(e);
    }
  }

  /* ---------------- GSAP animasyonları ---------------- */

  function initAnimations() {
    if (!window.gsap) return;
    var gsap = window.gsap;
    if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

    try {
      if (isReduced()) {
        gsap.set('[data-reveal]', { opacity: 1, clearProps: 'transform' });
        return;
      }

      var hero = $('.hero');
      if (hero) {
        var tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        var lines = $$('.hero h1 .line');

        tl.from('.hero .eyebrow', { y: 16, opacity: 0, duration: 0.6 })
          .from(lines, { yPercent: 105, opacity: 0, duration: 0.95, stagger: 0.1, ease: 'power4.out' }, 0.06)
          .from('.hero__sub', { y: 20, opacity: 0, duration: 0.75 }, '-=0.5')
          .from('.hero__actions > *', { y: 16, opacity: 0, duration: 0.55, stagger: 0.07 }, '-=0.45')
          .from('.hero__meta', { y: 12, opacity: 0, duration: 0.6 }, '-=0.4')
          .from('.hero__aurora', { opacity: 0, scale: 0.94, duration: 1.7, ease: 'sine.out' }, 0);
      }

      var reveals = gsap.utils.toArray('[data-reveal]');
      if (window.ScrollTrigger && reveals.length) {
        var hidden = reveals.filter(function (el) {
          return el.getBoundingClientRect().top > window.innerHeight * 0.88;
        });

        if (hidden.length) {
          gsap.set(hidden, { y: 24, opacity: 0 });
          window.ScrollTrigger.batch(hidden, {
            start: 'top 92%',
            once: true,
            batchMax: 6,
            onEnter: function (batch) {
              gsap.to(batch, {
                opacity: 1, y: 0, duration: 0.8, stagger: 0.06,
                ease: 'power3.out', clearProps: 'transform'
              });
            }
          });
        }

        var rescue = function () {
          var stuck = reveals.filter(function (el) {
            if (parseFloat(window.getComputedStyle(el).opacity) > 0.05) return false;
            var r = el.getBoundingClientRect();
            return r.top < window.innerHeight - 40 && r.bottom > 40;
          });
          if (stuck.length) {
            gsap.to(stuck, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out', overwrite: true, clearProps: 'transform' });
          }
        };

        window.setTimeout(function () { window.ScrollTrigger.refresh(); rescue(); }, 900);
        window.setTimeout(rescue, 2200);
        window.addEventListener('hashchange', function () { window.setTimeout(rescue, 300); });
        window.addEventListener('load', function () { window.setTimeout(rescue, 200); });

        var tick = false;
        window.addEventListener('scroll', function () {
          if (tick) return;
          tick = true;
          window.requestAnimationFrame(function () { tick = false; rescue(); });
        }, { passive: true });
      } else {
        gsap.set(reveals, { opacity: 1, y: 0 });
      }
    } catch (err) {
      $$('[data-reveal]').forEach(function (el) { el.style.opacity = 1; });
      if (window.console && console.warn) console.warn('Animasyon kurulamadı:', err);
    }
  }

  /* ---------------- galeri ---------------- */

  function imageProbe(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      var done = false;
      var finish = function (ok) { if (done) return; done = true; resolve(ok); };
      img.onload = function () { finish(img.naturalWidth > 0); };
      img.onerror = function () { finish(false); };
      img.src = src;
      window.setTimeout(function () { finish(false); }, 3200);
    });
  }

  /* HEAD ile yoklama: eksik dosya tarayıcı konsoluna 404 hatası yazdırmaz. */
  function probeOne(src) {
    if (!window.fetch) return imageProbe(src);

    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = window.setTimeout(function () { if (ctrl) ctrl.abort(); }, 3200);
    var opts = { method: 'HEAD', cache: 'no-store' };
    if (ctrl) opts.signal = ctrl.signal;

    return fetch(src, opts)
      .then(function (r) { window.clearTimeout(timer); return r.ok; })
      .catch(function () { window.clearTimeout(timer); return imageProbe(src); });
  }

  /* K3 — eğlence açıkken galeri her yüklemede karışır; Sıkıcı modda 01→07 sabit. */
  function isEglenceActive() {
    try {
      if (window.localStorage && window.localStorage.getItem('dorukEglence') === '0') return false;
    } catch (e) { /* gizli mod / erişim yok: varsayılan açık */ }
    try {
      var search = window.location.search || '';
      if (/(?:^|[?&])eglence=0(?:&|$)/.test(search.replace(/^\?/, ''))) return false;
      if (window.URLSearchParams) {
        var p = new window.URLSearchParams(search);
        if (p.get('eglence') === '0') return false;
      }
    } catch (e) { /* konum okunamadı: varsayılan açık */ }
    return true;
  }

  function shuffleCards(cards) {
    var arr = cards.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function resolveShot(shot) {
    var primary = 'screenshots/' + shot.file;
    return probeOne(primary).then(function (ok) {
      if (ok) return primary;
      if (!shot.fallback) return null;
      var alt = 'screenshots/' + shot.fallback;
      return probeOne(alt).then(function (ok2) { return ok2 ? alt : null; });
    });
  }

  function buildGallery() {
    var grid = $('#gallery');
    if (!grid) return;

    var results = SHOTS.map(resolveShot);

    Promise.all(results).then(function (sources) {
      var cards = [];
      sources.forEach(function (src, i) {
        if (src) cards.push({ src: src, shot: SHOTS[i] });
      });

      grid.innerHTML = '';
      grid.classList.toggle('is-full-last', cards.length >= 4 && cards.length % 3 === 1);
      grid.classList.toggle('is-single', cards.length === 1);

      if (!cards.length) {
        grid.innerHTML =
          '<div class="gallery__empty">' +
            '<div class="gallery__empty-icon" aria-hidden="true">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8"/></svg>' +
            '</div>' +
            '<strong>Ekran görüntüleri hazırlanıyor</strong>' +
            '<span>Kareler <code>screenshots/</code> klasörüne eklendiğinde burada otomatik görünür.</span>' +
          '</div>';
      }

      var ordered = isEglenceActive() ? shuffleCards(cards) : cards;

      ordered.forEach(function (c, i) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shot';
        btn.setAttribute('data-file', c.shot.file);
        btn.setAttribute('data-full', c.src);
        btn.setAttribute('data-title', c.shot.title);
        btn.setAttribute('data-desc', c.shot.desc);
        btn.setAttribute('aria-label', 'Büyüt: ' + c.shot.title + ' — ' + c.shot.desc);
        btn.innerHTML =
          '<span class="shot__media">' +
            '<img src="' + c.src + '" alt="' + c.shot.title + ' — ' + c.shot.desc + '" loading="' + (i > 2 ? 'lazy' : 'eager') + '" decoding="async" width="1280" height="800">' +
          '</span>' +
          '<span class="shot__info">' +
            '<span class="shot__title">' + c.shot.title + '</span>' +
            '<span class="shot__desc">' + c.shot.desc + '</span>' +
          '</span>';
        btn.addEventListener('click', function () {
          if (typeof window.__openLightbox === 'function') window.__openLightbox(btn);
        });
        grid.appendChild(btn);
      });

      var note = $('#galleryNote');
      if (note) {
        note.textContent = cards.length
          ? cards.length + ' / ' + SHOTS.length + ' kare yüklendi. Büyütmek için karta dokunun; oklarla gezinin.'
          : 'Kareler eklenince galeri kendiliğinden dolar.';
      }

      if (window.ScrollTrigger) window.ScrollTrigger.refresh();
    });
  }

  /* ---------------- lightbox ---------------- */

  function initLightbox() {
    var dlg = $('#lightbox');
    if (!dlg) return;

    var imgEl = $('img', dlg);
    var titleEl = $('.lightbox__title', dlg);
    var descEl = $('.lightbox__desc', dlg);
    var items = [];
    var index = 0;

    var show = function (i) {
      if (!items.length) return;
      index = (i + items.length) % items.length;
      var el = items[index];
      imgEl.src = el.getAttribute('data-full');
      imgEl.alt = el.getAttribute('aria-label') || '';
      titleEl.textContent = (index + 1) + ' / ' + items.length + ' · ' + (el.getAttribute('data-title') || '');
      descEl.textContent = el.getAttribute('data-desc') || '';
    };

    window.__openLightbox = function (el) {
      items = $$('.shot[data-full]');
      var i = items.indexOf(el);
      show(i < 0 ? 0 : i);
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    };

    $$('[data-lb]', dlg).forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-lb') === 'prev') show(index - 1);
        else show(index + 1);
      });
    });

    $$('[data-close]', dlg).forEach(function (b) {
      b.addEventListener('click', function () { dlg.close(); });
    });

    dlg.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') show(index + 1);
      if (e.key === 'ArrowLeft') show(index - 1);
    });

    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  }

  /* ---------------- kopyala ---------------- */

  function initCopy() {
    $$('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sel = btn.getAttribute('data-copy');
        var src = sel ? $(sel) : null;
        var text = src ? (src.textContent || '').trim() : '';
        if (!text) return;

        var finish = function (ok) {
          if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.textContent.trim());
          btn.textContent = ok ? 'Kopyalandı' : 'Kopyalanamadı';
          window.setTimeout(function () { btn.textContent = btn.getAttribute('data-label'); }, 1800);
        };

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { finish(true); }, function () { finish(false); });
        } else { finish(false); }
      });
    });
  }

  /* ---------------- başlat ---------------- */

  function boot() {
    initNav();
    initScrollSpy();
    initLightbox();
    buildGallery();
    initCopy();

    /* Örtü açıkken arka plan klavye/screen-reader için kapalı kalsın. */
    ['main', 'siteNav'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && document.documentElement.classList.contains('is-splashing')) el.setAttribute('inert', '');
    });

    runSplash(function () {
      initDownload();
      initAnimations();
      initEmbers();
      if (window.ScrollTrigger) window.ScrollTrigger.refresh();
    });

    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', function () {
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
