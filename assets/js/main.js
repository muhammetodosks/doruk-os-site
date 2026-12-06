/* ============================================================
   Doruk OS — ana betik
   Saf JS. GSAP yoksa site tamamen çalışır durumda kalır.
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- yapılandırma ---------------- */

  var SITE = {
    // ISO'yu yayınladıktan sonra doğrudan dosya bağlantısıyla değiştirin.
    downloadUrl: 'https://github.com/muhammetodosks/doruk-os-site/releases/latest',
    counterRead: 'https://api.counterapi.dev/v1/doruk-os/downloads',
    counterUp: 'https://api.counterapi.dev/v1/doruk-os/downloads/up',
    /* counterapi v1 410 (deprecated) döndürüyor: sıra abacus → counterapi → 5.000 taban.
       Konsolu gereksiz 410 hatasıyla doldurmamak için çalışan servis önce denenir. */
    fallbackRead: 'https://abacus.jasoncameron.dev/get/doruk-os/downloads',
    fallbackUp: 'https://abacus.jasoncameron.dev/hit/doruk-os/downloads',
    counterBase: 5000
  };

  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = motionQuery.matches;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function formatCount(n) {
    try {
      return new Intl.NumberFormat('tr-TR').format(n);
    } catch (e) {
      return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  /* ---------------- gezinme ---------------- */

  function initNav() {
    var nav = $('.nav');
    var toggle = $('.nav-toggle');
    var links = $('#navLinks') || $('.nav__links');

    if (nav) {
      var onScroll = function () {
        nav.classList.toggle('is-scrolled', window.scrollY > 8);
      };
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
    }

    if (!toggle || !links) return;

    var setOpen = function (open) {
      links.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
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

  /* ---------------- sayaç ---------------- */

  var counterState = { value: SITE.counterBase, els: [], live: false };

  function paintCounter(animate) {
    if (!counterState.els.length) return;
    var target = counterState.value;
    var suffix = '+';

    var writeAll = function (val) {
      var txt = formatCount(Math.round(val)) + suffix;
      counterState.els.forEach(function (el) { el.textContent = txt; });
    };

    if (!animate || reduced || !window.gsap) {
      writeAll(target);
    } else {
      var start = Math.max(0, Math.round(target * 0.9));
      var obj = { v: start };
      window.gsap.to(obj, {
        v: target,
        duration: 1.5,
        ease: 'power2.out',
        delay: 0.35,
        onUpdate: function () { writeAll(obj.v); },
        onComplete: function () { writeAll(target); }
      });
    }

    $$('.counter-badge').forEach(function (wrap) {
      wrap.setAttribute('title', liveTitle());
    });
  }

  function liveTitle() {
    return counterState.live
      ? 'Canlı sayaç — taban 5.000'
      : 'Çevrimdışı taban değer: 5.000';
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
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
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
    counterState.els = $$('[data-count]');
    paintCounter(true);
    if (!counterState.els.length || !window.fetch) return;

    /* 1) abacus (çalışan gerçek sayaç), 2) counterapi.dev v1, 3) 5.000 taban */
    fetchJson(SITE.fallbackRead, 3000)
      .then(pickCount)
      .catch(function () { return fetchJson(SITE.counterRead, 3000).then(pickCount); })
      .then(function (value) {
        counterState.live = true;
        counterState.value = value;
        paintCounter(false);
      })
      .catch(function () {
        counterState.live = false;
        counterState.value = SITE.counterBase;
        paintCounter(false);
      });
  }

  function initDownload() {
    readCounter();

    var buttons = $$('[data-download]');
    buttons.forEach(function (btn) {
      if (SITE.downloadUrl) {
        btn.setAttribute('href', SITE.downloadUrl);
        btn.setAttribute('rel', 'noopener');
      }
      btn.addEventListener('click', function () {
        bumpCounter();
      });
    });
  }

  function bumpCounter() {
    var KEY = 'doruk-counted';
    try {
      if (sessionStorage.getItem(KEY) === '1') return;
      sessionStorage.setItem(KEY, '1');
    } catch (e) { /* gizli mod: yine de bir kez dene */ }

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
      .catch(function () { /* sessiz: taban değer kalır */ });
  }

  /* ---------------- hero parçacıkları ---------------- */

  function initEmbers() {
    var host = $('.hero__aurora');
    if (!host || reduced || !window.gsap) return;

    for (var i = 0; i < 14; i++) {
      var e = document.createElement('span');
      e.className = 'ember';
      var left = 6 + Math.random() * 88;
      var dur = 9 + Math.random() * 8;
      var delay = Math.random() * 9;
      var size = 1.6 + Math.random() * 2.2;
      e.style.left = left + '%';
      e.style.width = size + 'px';
      e.style.height = size + 'px';
      e.style.animationDuration = dur + 's';
      e.style.animationDelay = '-' + delay + 's';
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

    document.documentElement.classList.add('anim-ready');

    try {
      if (reduced) {
        gsap.set('[data-reveal]', { opacity: 1, clearProps: 'transform' });
        document.documentElement.classList.remove('anim-ready');
        return;
      }

      /* hero girişi */
      var hero = $('.hero');
      if (hero) {
        var tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        var lines = $$('.hero h1 .line');

        tl.from('.hero .eyebrow', { y: 18, opacity: 0, duration: 0.7 })
          .from(lines, { yPercent: 105, opacity: 0, duration: 1, stagger: 0.11, ease: 'power4.out' }, 0.08)
          .from('.hero__sub', { y: 22, opacity: 0, duration: 0.8 }, '-=0.55')
          .from('.hero__actions > *', { y: 18, opacity: 0, duration: 0.6, stagger: 0.08 }, '-=0.5')
          .from('.hero__meta', { y: 14, opacity: 0, duration: 0.7 }, '-=0.45')
          .from('.hero__aurora', { opacity: 0, scale: 0.94, duration: 1.8, ease: 'sine.out' }, 0);

        if (window.ScrollTrigger) {
          gsap.to('.hero__inner', {
            yPercent: 8,
            opacity: 0.55,
            ease: 'none',
            scrollTrigger: {
              trigger: '.hero',
              start: 'top top',
              end: 'bottom top',
              scrub: true
            }
          });
        }
      }

      /* bölüm reveal */
      var reveals = gsap.utils.toArray('[data-reveal]');

      if (window.ScrollTrigger && reveals.length) {
        /* Yalnızca ekranın altında kalanları gizle: görünür içerik asla kaybolmasın. */
        var hidden = reveals.filter(function (el) {
          var r = el.getBoundingClientRect();
          return r.top > window.innerHeight * 0.88;
        });

        if (hidden.length) {
          gsap.set(hidden, { y: 26, opacity: 0 });

          window.ScrollTrigger.batch(hidden, {
            start: 'top 92%',
            once: true,
            batchMax: 6,
            onEnter: function (batch) {
              gsap.to(batch, {
                opacity: 1,
                y: 0,
                duration: 0.85,
                stagger: 0.07,
                ease: 'power3.out',
                clearProps: 'transform'
              });
            }
          });
        }

        /* Emniyet kemeri: animasyon bir sebeple çalışmazsa görünür alandaki
           içerik gizli kalmasın (hash ile derin bağlantı, sekme arka planda vb.). */
        var rescue = function () {
          var visibleHidden = reveals.filter(function (el) {
            var s = window.getComputedStyle(el);
            if (parseFloat(s.opacity) > 0.05) return false;
            var r = el.getBoundingClientRect();
            return r.top < window.innerHeight - 40 && r.bottom > 40;
          });
          if (visibleHidden.length) {
            gsap.to(visibleHidden, {
              opacity: 1,
              y: 0,
              duration: 0.5,
              ease: 'power2.out',
              overwrite: true,
              clearProps: 'transform'
            });
          }
        };

        window.setTimeout(function () {
          window.ScrollTrigger.refresh();
          rescue();
        }, 900);

        window.setTimeout(rescue, 2200);
        window.addEventListener('hashchange', function () { window.setTimeout(rescue, 300); });
        window.addEventListener('load', function () { window.setTimeout(rescue, 200); });

        var rescueTick = false;
        window.addEventListener('scroll', function () {
          if (rescueTick) return;
          rescueTick = true;
          window.requestAnimationFrame(function () { rescueTick = false; rescue(); });
        }, { passive: true });
      } else {
        gsap.set(reveals, { opacity: 1, y: 0 });
      }

      document.documentElement.classList.remove('anim-ready');
    } catch (err) {
      /* animasyon kurulamadı: içerik görünür kalsın */
      document.documentElement.classList.remove('anim-ready');
      $$('[data-reveal]').forEach(function (el) { el.style.opacity = 1; });
      if (window.console && console.warn) console.warn('Animasyon kurulamadı:', err);
    }
  }

  /* ---------------- galeri + lightbox ---------------- */

  var SHOTS = [
    { file: '01-desktop.png', cap: 'Doruk OS Karşılama — ilk açılış' },
    { file: '02-desktop.png', cap: 'İlk açılış — dil ve saat karşılama akışı' },
    { file: '03-magaza.png', cap: 'Doruk Mağaza — Flathub ve Snap' },
    { file: '04-tema.png', cap: 'Tema kataloğu ve gnome-tweaks' },
    { file: '05-kurulum.png', cap: 'Kurulum ekranı — Doruk OS 2.0' }
  ];

  function probe(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      var done = false;
      var finish = function (ok) { if (!done) { done = true; resolve(ok); } };
      img.onload = function () { finish(img.naturalWidth > 0); };
      img.onerror = function () { finish(false); };
      img.src = src;
      window.setTimeout(function () { finish(false); }, 3500);
    });
  }

  function buildGallery() {
    var grid = $('#gallery');
    if (!grid) return;

    var slots = $$('.shot', grid);
    if (!slots.length) return;

    var probes = SHOTS.map(function (s) {
      return probe('screenshots/' + s.file);
    });

    Promise.all(probes).then(function (results) {
      var found = 0;
      results.forEach(function (ok, i) {
        var slot = slots[i];
        if (!slot || !ok) return;
        found++;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'shot';
        btn.setAttribute('data-full', 'screenshots/' + SHOTS[i].file);
        btn.setAttribute('data-cap', SHOTS[i].cap);
        btn.setAttribute('aria-label', 'Ekran görüntüsünü büyüt: ' + SHOTS[i].cap);
        btn.innerHTML =
          '<img src="screenshots/' + SHOTS[i].file + '" alt="' + SHOTS[i].cap +
          '" loading="lazy" decoding="async" width="1600" height="1000">' +
          '<span class="shot__cap"><span>' + SHOTS[i].cap + '</span><span aria-hidden="true">Büyüt ↗</span></span>';

        slot.parentNode.replaceChild(btn, slot);
        bindLightboxTrigger(btn);
      });

      var note = $('#galleryNote');
      if (note) {
        note.textContent = found === 0
          ? 'Ekran görüntüleri hazırlanıyor. Dosyalar screenshots/ klasörüne eklendiğinde burada otomatik görünür.'
          : found + ' ekran görüntüsü. Büyütmek için karta tıklayın.';
      }

      if (window.ScrollTrigger) window.ScrollTrigger.refresh();
    });
  }

  function bindLightboxTrigger(btn) {
    btn.addEventListener('click', function () {
      if (typeof window.__openLightbox === 'function') window.__openLightbox(btn);
    });
  }

  function initLightbox() {
    var dlg = $('#lightbox');
    if (!dlg) return;

    var imgEl = $('img', dlg);
    var capEl = $('.lightbox__title', dlg);
    var items = [];
    var index = 0;

    var collect = function () {
      items = $$('.shot[data-full]');
    };

    var show = function (i) {
      if (!items.length) return;
      index = (i + items.length) % items.length;
      var el = items[index];
      imgEl.src = el.getAttribute('data-full');
      imgEl.alt = el.getAttribute('data-cap') || '';
      capEl.textContent = (index + 1) + ' / ' + items.length + ' — ' + (el.getAttribute('data-cap') || '');
    };

    window.__openLightbox = function (el) {
      collect();
      var i = items.indexOf(el);
      show(i < 0 ? 0 : i);
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    };

    $$('[data-lb]', dlg).forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-lb') === 'prev') show(index - 1);
        else if (b.getAttribute('data-lb') === 'next') show(index + 1);
      });
    });

    $$('[data-close]', dlg).forEach(function (b) {
      b.addEventListener('click', function () { dlg.close(); });
    });

    dlg.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') show(index + 1);
      if (e.key === 'ArrowLeft') show(index - 1);
    });

    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) dlg.close();
    });
  }

  /* ---------------- yardımcı: kopyala ---------------- */

  function initCopy() {
    $$('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sel = btn.getAttribute('data-copy');
        var src = sel ? $(sel) : null;
        var text = src ? (src.textContent || '').trim() : btn.getAttribute('data-copy-text') || '';
        if (!text) return;

        var finish = function (ok) {
          var old = btn.getAttribute('data-label') || btn.textContent.trim();
          if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', old);
          btn.textContent = ok ? 'Kopyalandı' : 'Kopyalanamadı';
          window.setTimeout(function () {
            btn.textContent = btn.getAttribute('data-label') || old;
          }, 1800);
        };

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { finish(true); }, function () { finish(false); });
        } else {
          finish(false);
        }
      });
    });
  }

  /* ---------------- başlat ---------------- */

  function boot() {
    initNav();
    initDownload();
    initLightbox();
    buildGallery();
    initCopy();
    initAnimations();
    initEmbers();

    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', function (e) {
        reduced = e.matches;
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
