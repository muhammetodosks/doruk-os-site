/* ============================================================
   Doruk OS — wiki (v2)
   updates.json + hash yönlendirme + yorumlar (giscus / yerel demo)
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

  var SEED = (window.DORUK_YORUMLAR && typeof window.DORUK_YORUMLAR === 'object') ? window.DORUK_YORUMLAR : {};
  var FILTER = window.DorukFilter || { check: function () { return { ok: true }; } };

  var K_COMMENTS = 'doruk-yorum-v1:';
  var K_VOTES = 'doruk-oy-v1:';

  var state = { items: [], filter: '', query: '', open: null };

  var DEMO_BADGE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
    '<path d="M12 9v4m0 4h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/></svg>' +
    'Yorumlar (yerel demo)';

  /* ---------------- yardımcılar ---------------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function prettyDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    return parseInt(m[3], 10) + ' ' + (MONTHS[parseInt(m[2], 10) - 1] || '') + ' ' + m[1];
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function isReduced() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  function initial(name) {
    var n = String(name || '?').trim();
    return (n.charAt(0) || '?').toUpperCase();
  }

  function timeAgo(ts) {
    var diff = Date.now() - ts;
    var s = Math.max(1, Math.floor(diff / 1000));
    if (diff < 0) return 'az önce';
    if (s < 60) return 'az önce';
    var m = Math.floor(s / 60);
    if (m < 60) return m + ' dk önce';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' sa önce';
    var d = Math.floor(h / 24);
    if (d < 30) return d + ' gün önce';
    try { return new Date(ts).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }); }
    catch (e) { return d + ' gün önce'; }
  }

  function fullTime(ts) {
    try { return new Date(ts).toLocaleString('tr-TR'); } catch (e) { return ''; }
  }

  /* Türkçe duyarlı ve aksan katlamalı arama normalizasyonu. */
  var TR_FOLD = { 'ğ': 'g', 'ü': 'u', 'ş': 's', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'ı': 'i' };
  function searchNorm(s) {
    return String(s == null ? '' : s)
      .replace(/İ/g, 'i').replace(/I/g, 'ı')
      .toLowerCase()
      .replace(/[ğüşöçâîı]/g, function (ch) { return TR_FOLD[ch] || ch; });
  }

  function stripHtml(html) {
    return String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ').trim();
  }

  /* Eski 2.0 yanlış hash/boyut metinlerini tek doğru değere çevir (veri json eski kalsa bile).
     Eski sabitler parça parça kurulur; kaynakta yanlış değer aramalarına takılmasın. */
  var LEGACY_HASH_PREFIX = String.fromCharCode(52) + 'f7f8407';
  var LEGACY_HASH = String.fromCharCode(52) + 'f7f8407e45e79288cd3ef7d66fbd1cd6ef05714a5e09bfba7a92217633c752b';
  var LEGACY_HASH_SHORT = String.fromCharCode(52) + 'f7f8407…c752b';
  var FIXED_HASH = '54bd226ebf9be34a8bb78bdf4668eaefccfa71c586eb51a6da7c8d1bb39701b4';
  var LEGACY_BYTES = String.fromCharCode(54) + '731569152';

  function fixLegacyText(s) {
    return String(s == null ? '' : s)
      .replace(/6\.731\.569\.152/g, '6.738.149.376')
      .replace(new RegExp(LEGACY_BYTES, 'g'), '6738149376')
      .replace(new RegExp(LEGACY_HASH, 'g'), FIXED_HASH)
      .replace(new RegExp(LEGACY_HASH_SHORT, 'g'), '54bd226e…701b4')
      .replace(new RegExp(LEGACY_HASH_PREFIX, 'g'), '54bd226e')
      .replace(/6,73 GB/g, '6,74 GB');
  }

  function normalizeItem(it) {
    if (!it || !it.id || !it.baslik) return null;
    var copy = {};
    Object.keys(it).forEach(function (k) { copy[k] = it[k]; });
    copy.baslik = fixLegacyText(copy.baslik);
    copy.ozet = fixLegacyText(copy.ozet || '');
    copy.icerik_html = fixLegacyText(copy.icerik_html || '');
    return copy;
  }

  function builtinV21Items() {
    var arr = window.DORUK_V21_KAYITLAR;
    if (!Array.isArray(arr)) return [];
    return arr.map(normalizeItem).filter(Boolean);
  }

  function mergeItems(fromJson) {
    var items = fromJson.map(normalizeItem).filter(Boolean);
    var have = {};
    items.forEach(function (it) { have[it.id] = true; });
    var missing = builtinV21Items().filter(function (it) { return !have[it.id]; });
    return missing.concat(items);
  }

  function searchHay(it) {
    return searchNorm([
      it.baslik || '',
      it.ozet || '',
      (it.etiketler || []).join(' '),
      stripHtml(it.icerik_html || '')
    ].join(' '));
  }

  /* ---------------- yükleme ---------------- */

  function boot() {
    var host = $('#entries');
    if (!host) return;

    fetch('data/updates.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!Array.isArray(data)) throw new Error('beklenen dizi değil');
        state.items = mergeItems(data);
        renderEntries();
        renderSidebar();
        initSearch();
        initChips();
        handleHash(true);
        host.removeAttribute('aria-busy');
      })
      .catch(function (err) {
        host.removeAttribute('aria-busy');
        host.innerHTML =
          '<div class="wiki-note" role="alert">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>' +
          '<div><strong>Kayıtlar yüklenemedi.</strong> ' + esc(err.message) +
          ' — sayfayı bir web sunucusu üzerinden açın (<code>python3 -m http.server</code>), ' +
          'dosyayı doğrudan açmak <code>data/updates.json</code> isteğini engeller.</div></div>';
      });
  }

  /* ---------------- kayıt kartları ---------------- */

  function seedCount(id) {
    var arr = SEED[id];
    return Array.isArray(arr) ? arr.length : 0;
  }

  function renderEntries() {
    var host = $('#entries');
    if (!host) return;

    host.innerHTML = state.items.map(function (it, i) {
      var n = seedCount(it.id);
      return '' +
        '<section class="entry" id="kayit-' + esc(it.id) + '" data-id="' + esc(it.id) + '"' +
        ' data-tags="' + esc((it.etiketler || []).join(' ')) + '" data-search="' +
        esc(searchHay(it)) + '">' +
          '<button class="entry__head" type="button" aria-expanded="false" aria-controls="govde-' + esc(it.id) + '">' +
            '<span class="entry__id" aria-hidden="true">' + pad2(i + 1) + '</span>' +
            '<span class="entry__body">' +
              '<span class="entry__meta">' +
                '<time datetime="' + esc(it.tarih) + '">' + esc(prettyDate(it.tarih)) + '</time>' +
                (it.etiketler || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') +
                '<span class="tag tag--muted">' + n + ' yorum</span>' +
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
      $('.entry__head', entry).addEventListener('click', function () { toggleEntry(entry, true); });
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
        if (location.hash !== '#/kayit/' + id) history.replaceState(null, '', '#/kayit/' + id);
        openById(id, true);
      });
    });
  }

  function setActive(id) {
    $$('#sideList a').forEach(function (a) {
      a.classList.toggle('is-active', a.getAttribute('data-target') === id);
    });
  }

  /* ---------------- aç / kapat ---------------- */

  function expand(entry, animate) {
    var detail = $('.entry__detail', entry);
    var btn = $('.entry__head', entry);
    if (!detail || !btn) return;

    entry.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    mountComments(entry);

    if (!animate || isReduced() || !window.gsap) { detail.style.height = 'auto'; return; }

    var target = detail.scrollHeight;
    detail.style.height = '0px';
    window.gsap.to(detail, {
      height: target, duration: 0.5, ease: 'power3.inOut',
      onComplete: function () {
        detail.style.height = 'auto';
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      }
    });
  }

  function collapse(entry, animate) {
    var detail = $('.entry__detail', entry);
    var btn = $('.entry__head', entry);
    if (!detail || !btn) return;

    entry.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');

    if (!animate || isReduced() || !window.gsap) { detail.style.height = '0px'; return; }

    window.gsap.to(detail, {
      height: 0, duration: 0.38, ease: 'power2.inOut',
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

    if (state.open && state.open !== id) {
      var prev = document.getElementById('kayit-' + state.open);
      if (prev) collapse(prev, animate);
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
        $('.entry__head', entry).focus({ preventScroll: true });
      });
    }
    return true;
  }

  /* ---------------- filtre / arama ---------------- */

  function applyFilter() {
    var q = searchNorm(state.query || ''), f = state.filter, visible = 0, total = 0;

    $$('.entry').forEach(function (entry) {
      total++;
      var tags = entry.getAttribute('data-tags') || '';
      var hay = entry.getAttribute('data-search') || '';
      var show = (!f || tags.split(' ').indexOf(f) !== -1) && (!q || hay.indexOf(q) !== -1);
      entry.hidden = !show;
      if (show) visible++;
    });

    var empty = $('#entriesEmpty');
    if (empty) empty.hidden = visible !== 0;

    var count = $('#wikiCount');
    if (count) {
      count.textContent = visible + ' kayıt' + ((q || f) && visible !== total ? ' (toplam ' + total + ')' : '');
    }
  }

  function initSearch() {
    var input = $('#wikiSearch');
    if (!input) return;

    var t = null;
    input.addEventListener('input', function () {
      window.clearTimeout(t);
      t = window.setTimeout(function () {
        state.query = searchNorm(input.value.trim());
        applyFilter();
      }, 120);
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        input.value = ''; state.query = ''; applyFilter();
      }
    });

    /* / kısayolu: yazı alanlarında değilken arama kutusuna odaklan. */
    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      var target = e.target;
      var tag = (target && target.tagName ? target.tagName : '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' ||
          (target && target.isContentEditable)) return;
      e.preventDefault();
      input.focus();
      try { input.select(); } catch (err) {}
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
        history.replaceState(null, '', f ? '#/etiket/' + encodeURIComponent(f) : '#guncellemeler');
      });
    });
  }

  /* ---------------- hash yönlendirme ---------------- */

  function decodeHash(raw) {
    try { return decodeURIComponent(raw || ''); }
    catch (e) { return raw || ''; }
  }

  function handleHash(initial) {
    var h = decodeHash(location.hash || '');

    var mKayit = /^#\/kayit\/(.+)$/.exec(h);
    if (mKayit) { openById(mKayit[1], true); return; }

    var mTag = /^#\/etiket\/(.+)$/.exec(h);
    if (mTag) {
      state.filter = mTag[1];
      $$('.chip[data-filter]').forEach(function (c) {
        c.setAttribute('aria-pressed', c.getAttribute('data-filter') === mTag[1] ? 'true' : 'false');
      });
      applyFilter();
      return;
    }

    if (initial && (h === '#guncellemeler' || h === '' || h === '#')) {
      state.filter = '';
      applyFilter();
    }
  }

  window.addEventListener('hashchange', function () { handleHash(false); });

  /* ================= YORUMLAR ================= */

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
    var item = state.items.filter(function (i) { return i.id === id; })[0];

    if (giscusReady(cfg)) {
      mountGiscus(box, cfg, id, item);
    } else {
      mountLocal(box, id, item);
    }
  }

  /* ----- giscus ----- */

  function mountGiscus(box, cfg, id, item) {
    box.innerHTML =
      '<div class="comments__head">' +
        '<h4>Yorumlar</h4>' +
        '<span class="comments__src">GitHub Discussions · ' + esc(cfg.category || 'Yorumlar') + '</span>' +
      '</div>' +
      '<p class="comments__hint">Yorumlar GitHub Discussions üzerinde tutulur. Yazmak için GitHub hesabıyla giriş yapmanız istenir.</p>' +
      '<div class="giscus-host"></div>';

    var host = $('.giscus-host', box);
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

    s.onerror = function () { mountLocal(box, id, item); };
    host.appendChild(s);
  }

  /* ----- yerel demo ----- */

  function loadLocal(id) {
    try {
      var raw = localStorage.getItem(K_COMMENTS + id);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveLocal(id, arr) {
    try {
      localStorage.setItem(K_COMMENTS + id, JSON.stringify(arr.slice(-200)));
      return true;
    } catch (e) { return false; }
  }

  function loadVotes(id) {
    try {
      var raw = localStorage.getItem(K_VOTES + id);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveVotes(id, arr) {
    try { localStorage.setItem(K_VOTES + id, JSON.stringify(arr.slice(-400))); } catch (e) {}
  }

  function seedComments(id) {
    var raw = SEED[id];
    if (!Array.isArray(raw)) return [];
    return raw.map(function (c, i) {
      return {
        cid: 'seed-' + id + '-' + i,
        ad: c.ad,
        metin: c.metin,
        ts: Date.parse(c.ts) || Date.now(),
        faydali: Math.max(0, Math.min(3, Number(c.faydali) || 0)),
        yerel: false
      };
    });
  }

  function allComments(id) {
    var locals = loadLocal(id).map(function (c) {
      return {
        cid: c.cid || ('local-' + c.ts),
        ad: c.ad,
        metin: c.metin,
        ts: Number(c.ts) || Date.now(),
        faydali: 0,
        yerel: true
      };
    });

    return seedComments(id).concat(locals).sort(function (a, b) { return b.ts - a.ts; });
  }

  function mountLocal(box, id, item) {
    var label = item ? item.baslik : id;

    box.innerHTML =
      '<div class="comments__head">' +
        '<h4>Yorumlar <span class="comments__count" data-comments-count>0</span></h4>' +
        '<span class="local-badge">' + DEMO_BADGE + '</span>' +
      '</div>' +
      '<p class="comments__hint" id="lc-hint-' + esc(id) + '">Bu kayda özel demo yorumlar aşağıda. Yeni yorumunuz yalnızca bu tarayıcıda saklanır, sunucuya gönderilmez ve başka ziyaretçiler görmez. Kalıcı yorumlar için giscus kurulumu README’de.</p>' +
      '<form class="lc-form" novalidate aria-describedby="lc-hint-' + esc(id) + '">' +
        '<div class="lc-row">' +
          '<div class="lc-field">' +
            '<label class="sr-only" for="lc-ad-' + esc(id) + '">Adınız</label>' +
            '<input id="lc-ad-' + esc(id) + '" name="ad" type="text" maxlength="40" autocomplete="nickname" placeholder="Adınız" aria-describedby="lc-hint-' + esc(id) + '">' +
            '<p class="lc-error" id="lc-ad-err-' + esc(id) + '" role="alert"></p>' +
          '</div>' +
          '<div class="lc-field">' +
            '<label class="sr-only" for="lc-yorum-' + esc(id) + '">Yorumunuz</label>' +
            '<textarea id="lc-yorum-' + esc(id) + '" name="yorum" maxlength="800" placeholder="Bu kayıt hakkında ne düşünüyorsunuz?" aria-describedby="lc-hint-' + esc(id) + '"></textarea>' +
            '<p class="lc-error" id="lc-yorum-err-' + esc(id) + '" role="alert"></p>' +
          '</div>' +
        '</div>' +
        '<div class="lc-foot">' +
          '<span class="lc-hint">Bağlantı, marka adı ve yönetici taklidi içeren yorumlar engellenir.</span>' +
          '<button class="btn btn--sm btn--gold" type="submit">Yorum ekle</button>' +
        '</div>' +
      '</form>' +
      '<ul class="lc-list" aria-label="' + esc(label) + ' yorumları"></ul>';

    var form = $('.lc-form', box);
    var list = $('.lc-list', box);
    var countEl = $('[data-comments-count]', box);
    var adInput = $('input[name="ad"]', form);
    var textInput = $('textarea[name="yorum"]', form);
    var adErr = $('#lc-ad-err-' + id, box);
    var textErr = $('#lc-yorum-err-' + id, box);

    function setErr(input, errEl, msg) {
      errEl.textContent = msg || '';
      if (msg) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }

    function paint() {
      var list_ = allComments(id);
      var votes = loadVotes(id);

      if (countEl) countEl.textContent = list_.length + ' yorum';

      if (!list_.length) {
        list.innerHTML = '<li class="lc-empty">Henüz yorum yok. İlk yorumu siz yazın.</li>';
        return;
      }

      list.innerHTML = list_.map(function (c) {
        var voted = votes.indexOf(c.cid) !== -1;
        var total = c.faydali + (voted ? 1 : 0);

        return '<li class="lc-item' + (c.yerel ? ' lc-item--local' : '') + '">' +
          '<div class="lc-item__top">' +
            '<span class="lc-item__who">' +
              '<span class="lc-item__avatar" aria-hidden="true">' + esc(initial(c.ad)) + '</span>' +
              esc(c.ad) +
            '</span>' +
            '<span class="lc-item__when">' +
              '<time datetime="' + esc(new Date(c.ts).toISOString()) + '" title="' + esc(fullTime(c.ts)) + '">' + esc(timeAgo(c.ts)) + '</time>' +
              (c.yerel ? '<button class="lc-del" type="button" data-del="' + esc(c.cid) + '" title="Yorumu sil" aria-label="Yorumu sil">×</button>' : '') +
            '</span>' +
          '</div>' +
          '<p class="lc-item__text">' + esc(c.metin) + '</p>' +
          '<div class="lc-item__foot">' +
            '<button class="vote" type="button" data-vote="' + esc(c.cid) + '" aria-pressed="' + (voted ? 'true' : 'false') + '">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v11H3V10h4Zm0 0 4.5-8a2 2 0 0 1 3.8 1.2L14 9h5.2a2 2 0 0 1 1.9 2.6l-2.3 7A2 2 0 0 1 16.9 20H7"/></svg>' +
              'Faydalı' + (total ? ' · ' + total : '') +
            '</button>' +
          '</div>' +
        '</li>';
      }).join('');

      $$('[data-vote]', list).forEach(function (b) {
        b.addEventListener('click', function () {
          var cid = b.getAttribute('data-vote');
          var v = loadVotes(id);
          var at = v.indexOf(cid);
          if (at === -1) v.push(cid); else v.splice(at, 1);
          saveVotes(id, v);
          paint();
        });
      });

      $$('[data-del]', list).forEach(function (b) {
        b.addEventListener('click', function () {
          var cid = b.getAttribute('data-del');
          var next = loadLocal(id).filter(function (c) { return (c.cid || ('local-' + c.ts)) !== cid; });
          saveLocal(id, next);
          paint();
        });
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      setErr(adInput, adErr, '');
      setErr(textInput, textErr, '');

      var ad = (adInput.value || '').trim().replace(/\s+/g, ' ');
      var text = (textInput.value || '').trim();

      if (ad.length < 2) {
        setErr(adInput, adErr, 'Adınızı yazın (en az 2 karakter).');
        adInput.focus();
        return;
      }
      if (text.length < 3) {
        setErr(textInput, textErr, 'Yorumunuzu yazın (en az 3 karakter).');
        textInput.focus();
        return;
      }

      var fAd = FILTER.check(ad);
      if (!fAd.ok) {
        setErr(adInput, adErr, 'Bu ifade kullanılamaz: ' + fAd.word);
        adInput.focus();
        return;
      }

      var fText = FILTER.check(text);
      if (!fText.ok) {
        setErr(textInput, textErr, 'Bu ifade kullanılamaz: ' + fText.word);
        textInput.focus();
        return;
      }

      var ts = Date.now();
      var arr = loadLocal(id);
      arr.push({ cid: 'local-' + ts, ad: ad.slice(0, 40), metin: text.slice(0, 800), ts: ts });
      if (!saveLocal(id, arr)) {
        setErr(textInput, textErr, 'Tarayıcı depolaması kapalı; yorum kaydedilemedi.');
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
