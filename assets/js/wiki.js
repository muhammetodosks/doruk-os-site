/* ============================================================
   Doruk OS — wiki
   data/updates.json okur, hash yönlendirmesi ve yorumlar.
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

  var state = {
    items: [],
    filter: '',
    query: '',
    open: null,
    loaded: false
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function prettyDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    var d = parseInt(m[3], 10);
    var mo = parseInt(m[2], 10) - 1;
    return d + ' ' + (MONTHS[mo] || '') + ' ' + m[1];
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  /* ---------------- yükleme ---------------- */

  function boot() {
    var host = $('#entries');
    if (!host) return;

    var sidebar = $('#sideList');

    fetch('data/updates.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('beklenen dizi değil');
        state.items = data.filter(function (it) { return it && it.id && it.baslik; });
        state.loaded = true;
        renderEntries();
        if (sidebar) renderSidebar();
        initSearch();
        initChips();
        handleHash(true);
        host.removeAttribute('aria-busy');
      })
      .catch(function (err) {
        state.loaded = true;
        host.removeAttribute('aria-busy');
        host.innerHTML =
          '<div class="wiki-note" role="alert">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>' +
          '<div><strong>Kayıtlar yüklenemedi.</strong> ' + esc(err.message) +
          ' — sayfayı bir web sunucusu üzerinden açın (<code>python3 -m http.server</code>), ' +
          'dosyayı doğrudan açmak <code>data/updates.json</code> isteğini engeller.</div></div>';
      });
  }

  /* ---------------- kartlar ---------------- */

  function renderEntries() {
    var host = $('#entries');
    if (!host) return;

    host.innerHTML = state.items.map(function (it, i) {
      return '' +
        '<section class="entry" id="kayit-' + esc(it.id) + '" data-id="' + esc(it.id) + '"' +
        ' data-tags="' + esc((it.etiketler || []).join(' ')) + '" data-search="' +
        esc((it.baslik + ' ' + (it.ozet || '') + ' ' + (it.etiketler || []).join(' ')).toLowerCase()) + '">' +
          '<button class="entry__head" type="button" aria-expanded="false" aria-controls="govde-' + esc(it.id) + '">' +
            '<span class="entry__id" aria-hidden="true">' + pad2(i + 1) + '</span>' +
            '<span class="entry__body">' +
              '<span class="entry__meta">' +
                '<time datetime="' + esc(it.tarih) + '">' + esc(prettyDate(it.tarih)) + '</time>' +
                (it.etiketler || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') +
              '</span>' +
              '<span class="entry__title" role="heading" aria-level="2">' + esc(it.baslik) + '</span>' +
              '<span class="entry__sum">' + esc(it.ozet || '') + '</span>' +
            '</span>' +
            '<span class="entry__chev" aria-hidden="true">' +
              '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>' +
            '</span>' +
          '</button>' +
          '<div class="entry__detail" id="govde-' + esc(it.id) + '">' +
            '<div class="entry__inner">' +
              '<div class="prose">' + (it.icerik_html || '') + '</div>' +
              '<div class="comments" data-comments-for="' + esc(it.id) + '" id="yorumlar-' + esc(it.id) + '"></div>' +
            '</div>' +
          '</div>' +
        '</section>';
    }).join('');

    $$('.entry', host).forEach(function (entry) {
      var btn = $('.entry__head', entry);
      btn.addEventListener('click', function () { toggleEntry(entry, true); });
    });

    applyFilter();
  }

  function renderSidebar() {
    var list = $('#sideList');
    if (!list) return;

    list.innerHTML = state.items.map(function (it) {
      return '<li><a href="#/kayit/' + esc(it.id) + '" data-target="' + esc(it.id) + '">' +
        '<span class="t">' + esc(it.baslik) + '</span>' +
        '<time datetime="' + esc(it.tarih) + '">' + esc(prettyDate(it.tarih)) + '</time>' +
        '</a></li>';
    }).join('');

    $$('a', list).forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var id = a.getAttribute('data-target');
        if (location.hash !== '#/kayit/' + id) {
          history.replaceState(null, '', '#/kayit/' + id);
        }
        openById(id, true);
        setActive(id);
      });
    });
  }

  function setActive(id) {
    $$('#sideList a').forEach(function (a) {
      a.classList.toggle('is-active', a.getAttribute('data-target') === id);
    });
  }

  /* ---------------- aç / kapat ---------------- */

  function detailOf(entry) { return $('.entry__detail', entry); }
  function headOf(entry) { return $('.entry__head', entry); }

  function isReduced() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function expand(entry, animate) {
    var detail = detailOf(entry);
    var btn = headOf(entry);
    if (!detail || !btn) return;

    entry.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    mountComments(entry);

    if (!animate || isReduced() || !window.gsap) {
      detail.style.height = 'auto';
      return;
    }

    var target = detail.scrollHeight;
    detail.style.height = '0px';
    window.gsap.to(detail, {
      height: target,
      duration: 0.5,
      ease: 'power3.inOut',
      onComplete: function () {
        detail.style.height = 'auto';
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      }
    });
  }

  function collapse(entry, animate) {
    var detail = detailOf(entry);
    var btn = headOf(entry);
    if (!detail || !btn) return;

    entry.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');

    if (!animate || isReduced() || !window.gsap) {
      detail.style.height = '0px';
      return;
    }

    window.gsap.to(detail, {
      height: 0,
      duration: 0.38,
      ease: 'power2.inOut',
      onComplete: function () { detail.style.height = '0px'; }
    });
  }

  function toggleEntry(entry, animate) {
    var id = entry.getAttribute('data-id');
    if (entry.classList.contains('is-open')) {
      collapse(entry, animate);
      if (state.open === id) state.open = null;
      history.replaceState(null, '', '#guncellemeler');
      setActive(null);
      return;
    }

    if (state.open) {
      var prev = document.getElementById('kayit-' + state.open);
      if (prev && prev !== entry) collapse(prev, animate);
    }

    state.open = id;
    expand(entry, animate);
    history.replaceState(null, '', '#/kayit/' + id);
    setActive(id);
  }

  function resetFilters() {
    if (!state.filter && !state.query) return;
    state.filter = '';
    state.query = '';
    var search = $('#wikiSearch');
    if (search) search.value = '';
    $$('.chip[data-filter]').forEach(function (c) {
      c.setAttribute('aria-pressed', c.getAttribute('data-filter') === '' ? 'true' : 'false');
    });
    applyFilter();
  }

  function openById(id, scroll) {
    var entry = document.getElementById('kayit-' + id);
    if (!entry) return false;

    resetFilters();

    if (state.open && state.open !== id) {
      var prev = document.getElementById('kayit-' + state.open);
      if (prev) collapse(prev, false);
    }

    state.open = id;
    expand(entry, true);
    setActive(id);
    applyFilter();

    if (scroll) {
      window.requestAnimationFrame(function () {
        entry.scrollIntoView({ behavior: isReduced() ? 'auto' : 'smooth', block: 'start' });
        var btn = headOf(entry);
        if (btn) btn.focus({ preventScroll: true });
      });
    }
    return true;
  }

  /* ---------------- filtre / arama ---------------- */

  function applyFilter() {
    var q = state.query;
    var f = state.filter;
    var visible = 0;

    $$('.entry').forEach(function (entry) {
      var tags = entry.getAttribute('data-tags') || '';
      var hay = entry.getAttribute('data-search') || '';
      var okTag = !f || tags.split(' ').indexOf(f) !== -1;
      var okQ = !q || hay.indexOf(q) !== -1;
      var show = okTag && okQ;
      entry.hidden = !show;
      if (show) visible++;
    });

    var empty = $('#entriesEmpty');
    if (empty) empty.hidden = visible !== 0;
  }

  function initSearch() {
    var input = $('#wikiSearch');
    if (!input) return;

    var t = null;
    input.addEventListener('input', function () {
      window.clearTimeout(t);
      t = window.setTimeout(function () {
        state.query = input.value.trim().toLowerCase();
        applyFilter();
      }, 120);
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        input.value = '';
        state.query = '';
        applyFilter();
      }
    });
  }

  function initChips() {
    $$('.chip[data-filter]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var f = chip.getAttribute('data-filter') || '';
        state.filter = f;

        $$('.chip[data-filter]').forEach(function (c) {
          c.setAttribute('aria-pressed', c === chip ? 'true' : 'false');
        });

        applyFilter();

        if (f) history.replaceState(null, '', '#/etiket/' + encodeURIComponent(f));
        else history.replaceState(null, '', '#guncellemeler');
      });
    });
  }

  /* ---------------- hash yönlendirme ---------------- */

  function handleHash(initial) {
    var h = decodeURIComponent(location.hash || '');

    var mKayit = /^#\/kayit\/(.+)$/.exec(h);
    if (mKayit) {
      var id = mKayit[1];
      if (openById(id, true)) return;
      return;
    }

    var mTag = /^#\/etiket\/(.+)$/.exec(h);
    if (mTag) {
      var tag = mTag[1];
      state.filter = tag;
      $$('.chip[data-filter]').forEach(function (c) {
        c.setAttribute('aria-pressed', c.getAttribute('data-filter') === tag ? 'true' : 'false');
      });
      applyFilter();
      return;
    }

    if (h === '#guncellemeler' || h === '' || h === '#') {
      if (initial) {
        state.filter = '';
        applyFilter();
      }
    }
  }

  window.addEventListener('hashchange', function () { handleHash(false); });

  /* ---------------- yorumlar ---------------- */

  var GISCUS_KEY = 'doruk-yorum-v1:';

  function readGiscusConfig() {
    var el = $('#giscusConfig');
    if (!el) return null;
    var d = el.dataset;
    return {
      repo: (d.repo || '').trim(),
      repoId: (d.repoId || '').trim(),
      category: (d.category || '').trim(),
      categoryId: (d.categoryId || '').trim()
    };
  }

  function giscusReady(cfg) {
    if (!cfg) return false;
    var bad = function (v) { return !v || /^(REPO_ID|CATEGORY_ID|BURAYA)/i.test(v); };
    return !bad(cfg.repo) && !bad(cfg.repoId) && !bad(cfg.categoryId);
  }

  function mountComments(entry) {
    var box = $('[data-comments-for]', entry);
    if (!box || box.getAttribute('data-mounted') === '1') return;
    box.setAttribute('data-mounted', '1');

    var id = entry.getAttribute('data-id');
    var cfg = readGiscusConfig();
    var title = state.items.filter(function (i) { return i.id === id; })[0];
    var label = title ? title.baslik : id;

    box.innerHTML =
      '<div class="comments__head">' +
        '<h4>Yorumlar</h4>' +
        '<span class="local-badge" id="yorumRozet-' + esc(id) + '" hidden></span>' +
      '</div>' +
      '<div class="giscus-host" data-term="' + esc('doruk-os/' + id) + '"></div>';

    if (giscusReady(cfg)) {
      mountGiscus(box, cfg, id, label);
    } else {
      mountLocal(box, id, label);
    }
  }

  function mountGiscus(box, cfg, id, label) {
    var host = $('.giscus-host', box);
    if (!host) return;

    var s = document.createElement('script');
    s.src = 'https://giscus.app/client.js';
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.setAttribute('data-repo', cfg.repo);
    s.setAttribute('data-repo-id', cfg.repoId);
    s.setAttribute('data-category', cfg.category);
    s.setAttribute('data-category-id', cfg.categoryId);
    s.setAttribute('data-mapping', 'specific');
    s.setAttribute('data-term', 'doruk-os/' + id);
    s.setAttribute('data-strict', '0');
    s.setAttribute('data-reactions-enabled', '1');
    s.setAttribute('data-emit-metadata', '0');
    s.setAttribute('data-input-position', 'bottom');
    s.setAttribute('data-theme', 'dark_dimmed');
    s.setAttribute('data-lang', 'tr');
    s.setAttribute('data-loading', 'lazy');

    s.onerror = function () {
      /* giscus yüklenemedi (ağ/CSP): yerel yoruma düş */
      host.innerHTML = '';
      mountLocal(box, id, label);
    };

    host.appendChild(s);

    var hint = document.createElement('p');
    hint.className = 'comments__hint';
    hint.textContent = 'Yorumlar GitHub Discussions üzerinde tutulur (kategori: ' +
      (cfg.category || 'Yorumlar') + '). Yazmak için GitHub hesabıyla giriş yapmanız istenir.';
    box.insertBefore(hint, host);
  }

  function loadLocal(id) {
    try {
      var raw = localStorage.getItem(GISCUS_KEY + id);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveLocal(id, arr) {
    try {
      localStorage.setItem(GISCUS_KEY + id, JSON.stringify(arr.slice(0, 200)));
      return true;
    } catch (e) { return false; }
  }

  function timeAgo(ts) {
    var s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
    if (s < 60) return 'az önce';
    var m = Math.floor(s / 60);
    if (m < 60) return m + ' dk önce';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' sa önce';
    var d = Math.floor(h / 24);
    if (d < 30) return d + ' gün önce';
    try {
      return new Date(ts).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { return d + ' gün önce'; }
  }

  function mountLocal(box, id, label) {
    var badge = $('#yorumRozet-' + id);
    if (badge) {
      badge.hidden = false;
      badge.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
        '<path d="M12 9v4m0 4h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/></svg>' +
        'Yorumlar (yerel demo)';
    }

    var hint = document.createElement('p');
    hint.className = 'comments__hint';
    hint.textContent = 'giscus henüz yapılandırılmadı. Yorumlar yalnızca bu tarayıcıda saklanır, ' +
      'sunucuya gönderilmez ve başka ziyaretçiler görmez. Kalıcı yorumlar için README\u2019deki ' +
      'giscus kurulumunu tamamlayın.';

    var host = $('.giscus-host', box);
    if (!host) return;
    box.insertBefore(hint, host);

    host.innerHTML =
      '<div class="local-comments">' +
        '<form class="lc-form" novalidate>' +
          '<div class="lc-row">' +
            '<label class="sr-only" for="lc-ad-' + esc(id) + '">Adınız</label>' +
            '<input id="lc-ad-' + esc(id) + '" name="ad" type="text" maxlength="40" autocomplete="nickname" placeholder="Adınız">' +
            '<label class="sr-only" for="lc-yorum-' + esc(id) + '">Yorumunuz</label>' +
            '<textarea id="lc-yorum-' + esc(id) + '" name="yorum" maxlength="800" placeholder="Bu kayıt hakkında ne düşünüyorsunuz?"></textarea>' +
          '</div>' +
          '<div class="lc-foot">' +
            '<span class="lc-count" aria-live="polite">0 yorum</span>' +
            '<span class="lc-msg" role="status"></span>' +
            '<button class="btn btn--sm btn--gold" type="submit">Yorum ekle</button>' +
          '</div>' +
        '</form>' +
        '<ul class="lc-list" aria-label="Yerel yorumlar"></ul>' +
      '</div>';

    var form = $('.lc-form', host);
    var list = $('.lc-list', host);
    var count = $('.lc-count', host);
    var msg = $('.lc-msg', host);
    var adInput = $('input[name="ad"]', form);
    var textInput = $('textarea[name="yorum"]', form);

    function paint() {
      var arr = loadLocal(id);
      /* yeniden eskiye */
      var sorted = arr.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });

      count.textContent = sorted.length + ' yorum';

      if (!sorted.length) {
        list.innerHTML = '<li class="lc-empty">Henüz yorum yok. İlk yorumu siz yazın.</li>';
        return;
      }

      list.innerHTML = sorted.map(function (c) {
        return '<li class="lc-item" data-ts="' + esc(c.ts) + '">' +
          '<div class="lc-item__top">' +
            '<span class="lc-item__who">' + esc(c.ad || 'Anonim') + '</span>' +
            '<span class="lc-item__when" title="' + esc(new Date(c.ts).toLocaleString('tr-TR')) + '">' +
              esc(timeAgo(c.ts)) +
              ' <button class="icon-btn" type="button" data-del="' + esc(c.ts) + '" title="Yorumu sil" aria-label="Yorumu sil" style="width:22px;height:22px;border:0;background:none;color:#6f7a8d;margin-left:4px">&times;</button>' +
            '</span>' +
          '</div>' +
          '<p class="lc-item__text">' + esc(c.text) + '</p>' +
        '</li>';
      }).join('');

      $$('[data-del]', list).forEach(function (b) {
        b.addEventListener('click', function () {
          var ts = Number(b.getAttribute('data-del'));
          var next = loadLocal(id).filter(function (c) { return Number(c.ts) !== ts; });
          saveLocal(id, next);
          paint();
        });
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ad = (adInput.value || '').trim();
      var text = (textInput.value || '').trim();

      if (ad.length < 2) {
        msg.textContent = 'En az 2 karakterlik bir ad yazın.';
        adInput.focus();
        return;
      }
      if (text.length < 3) {
        msg.textContent = 'Yorum en az 3 karakter olmalı.';
        textInput.focus();
        return;
      }
      if (/https?:\/\//i.test(text)) {
        msg.textContent = 'Bağlantı içeren yorumlar yerel demoda kabul edilmez.';
        return;
      }

      msg.textContent = '';
      var arr = loadLocal(id);
      arr.push({ ad: ad.slice(0, 40), text: text.slice(0, 800), ts: Date.now() });
      if (!saveLocal(id, arr)) {
        msg.textContent = 'Tarayıcı depolaması kapalı; yorum kaydedilemedi.';
        return;
      }

      textInput.value = '';
      paint();

      if (window.gsap && !isReduced()) {
        var first = $('.lc-item', list);
        if (first) window.gsap.from(first, { opacity: 0, y: -8, duration: 0.35, ease: 'power2.out' });
      }
    });

    paint();
  }

  /* ---------------- başlat ---------------- */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
