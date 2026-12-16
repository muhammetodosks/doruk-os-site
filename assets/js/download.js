/* ============================================================
   Doruk OS — indir.html (indirme merkezi) betiği
   Tek doğruluk kaynağı: data/download.json
   - JSON okunamazsa (file:// veya ağ hatası) gömülü yedeğe düşer.
   - Sürüm/boyut/sha256/parça tablosu/komutlar JSON'dan üretilir.
   - GitHub Releases API'den gerçek download_count toplamı (10 dk cache).
   - K2: eglence aktifken [data-download] tıklamasında üçlü onay kapısı.
   ============================================================ */
(function () {
  'use strict';

  var RELEASES_API = 'https://api.github.com/repos/muhammetodosks/doruk-os-site/releases/tags/';
  var COUNT_CACHE_PREFIX = 'dorukReleaseCount:';
  var COUNT_CACHE_TTL = 10 * 60 * 1000; /* 10 dakika */

  /* Gömülü yedek: yalnızca data/download.json okunamazsa kullanılır.
     JSON güncellendiğinde bu değerler de aynı kaynaktan senkronlanmalıdır. */
  var FALLBACK = {
    version: '2.1',
    file: 'doruk-os-2.1-amd64.iso',
    size_bytes: 6738149376,
    size_human: '6,74 GB',
    sha256: '0b93181c69f77b6a07c7671fc48b927a5cec5c8cf41755b719f04aaaefe7123d',
    release_tag: 'v2.1',
    release_url: 'https://github.com/muhammetodosks/doruk-os-site/releases/tag/v2.1',
    part_size_limit_mb: 1700,
    parts: [
      {
        name: 'doruk-os-2.1-amd64.iso.part-01',
        bytes: 1684537344,
        sha256: '324b4f323cb3956b1401ebfbf345e0c2450dda3bf0f01655b10eb8d21b5daee9',
        url: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/doruk-os-2.1-amd64.iso.part-01'
      },
      {
        name: 'doruk-os-2.1-amd64.iso.part-02',
        bytes: 1684537344,
        sha256: '03a41963a6a420c1e084df461d0453132bc5fb20a6c323f21a2b29ffca44f71d',
        url: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/doruk-os-2.1-amd64.iso.part-02'
      },
      {
        name: 'doruk-os-2.1-amd64.iso.part-03',
        bytes: 1684537344,
        sha256: '6ffe0e01707eaf1baaa2eb79f24a4e2dd5e8523db819d1bda043a0fd3abc6726',
        url: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/doruk-os-2.1-amd64.iso.part-03'
      },
      {
        name: 'doruk-os-2.1-amd64.iso.part-04',
        bytes: 1684537344,
        sha256: 'c92a29d1474f1729e1edbcbc65999f951e0a60b882cf41e911bdae9b27f5f138',
        url: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/doruk-os-2.1-amd64.iso.part-04'
      }
    ],
    assets: {
      SHA256SUMS: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/SHA256SUMS.txt',
      birlestir_sh: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/birlestir.sh',
      birlestir_ps1: 'https://github.com/muhammetodosks/doruk-os-site/releases/download/v2.1/birlestir.ps1'
    }
  };

  var state = { data: FALLBACK, source: 'fallback' };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function formatInt(n) {
    n = Number(n);
    if (!isFinite(n)) return '—';
    try {
      return new Intl.NumberFormat('tr-TR').format(n);
    } catch (e) {
      return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }
  }

  function formatDecimal(n, digits) {
    n = Number(n);
    if (!isFinite(n)) return '—';
    try {
      return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
    } catch (e) {
      return n.toFixed(digits).replace('.', ',');
    }
  }

  function sizeGiB(bytes) { return formatDecimal(Number(bytes) / 1073741824, 2) + ' GiB'; }
  function sizeGB(bytes) { return formatDecimal(Number(bytes) / 1000000000, 2) + ' GB'; }

  function getPath(obj, path) {
    if (!obj || !path) return undefined;
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function isValidData(d) {
    return !!d &&
      typeof d === 'object' &&
      typeof d.file === 'string' && d.file.length > 0 &&
      typeof d.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(d.sha256) &&
      isFinite(Number(d.size_bytes)) && Number(d.size_bytes) > 0 &&
      Array.isArray(d.parts) && d.parts.length > 0;
  }

  function setCode(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function partSizeLabel(parts) {
    if (!parts.length) return '—';
    var sizes = [];
    parts.forEach(function (p) {
      var b = Number(p && p.bytes);
      if (isFinite(b) && sizes.indexOf(b) === -1) sizes.push(b);
    });
    if (!sizes.length) return '—';
    sizes.sort(function (a, b) { return a - b; });
    if (sizes.length === 1) return formatInt(sizes[0]) + ' bayt';
    return formatInt(sizes[0]) + '–' + formatInt(sizes[sizes.length - 1]) + ' bayt';
  }

  function bindValue(data, key) {
    var parts = Array.isArray(data.parts) ? data.parts : [];
    switch (key) {
      case 'version': return data.version;
      case 'file': return data.file;
      case 'sha256': return data.sha256;
      case 'shaShort':
        return typeof data.sha256 === 'string' && data.sha256.length >= 13
          ? data.sha256.slice(0, 8) + '…' + data.sha256.slice(-5)
          : '—';
      case 'sizeBytes': return formatInt(data.size_bytes);
      case 'sizeHuman': return data.size_human || sizeGB(data.size_bytes);
      case 'sizeGiB': return sizeGiB(data.size_bytes);
      case 'sizeSummary':
        return formatInt(data.size_bytes) + ' bayt · ' + (data.size_human || sizeGB(data.size_bytes)) + ' (' + sizeGiB(data.size_bytes) + ')';
      case 'partCount': return String(parts.length);
      case 'partSize': return partSizeLabel(parts);
      case 'release_tag': return data.release_tag || '';
      case 'release_url': return data.release_url || '';
      default: return getPath(data, key);
    }
  }

  function renderParts(data) {
    var tbody = document.getElementById('partsBody');
    if (!tbody) return;
    var parts = Array.isArray(data.parts) ? data.parts : [];
    while (tbody.firstChild) tbody.removeChild(tbody.firstChild);

    if (!parts.length) {
      var trEmpty = document.createElement('tr');
      var tdEmpty = document.createElement('td');
      tdEmpty.colSpan = 4;
      tdEmpty.textContent = 'Parça bilgisi bulunamadı.';
      trEmpty.appendChild(tdEmpty);
      tbody.appendChild(trEmpty);
      return;
    }

    parts.forEach(function (part) {
      part = part || {};
      var tr = document.createElement('tr');

      var tdName = document.createElement('td');
      var code = document.createElement('code');
      code.className = 'part-name';
      code.textContent = part.name || '—';
      tdName.appendChild(code);

      var tdSize = document.createElement('td');
      tdSize.textContent = formatInt(part.bytes) + ' bayt';

      var tdSha = document.createElement('td');
      if (typeof part.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(part.sha256)) {
        var shaCode = document.createElement('code');
        shaCode.className = 'part-sha';
        shaCode.textContent = part.sha256;
        tdSha.appendChild(shaCode);
      } else {
        var shaPending = document.createElement('span');
        shaPending.className = 'part-sha part-sha--pending';
        shaPending.textContent = 'yayın sonrası';
        tdSha.appendChild(shaPending);
      }

      var tdAction = document.createElement('td');
      var a = document.createElement('a');
      a.className = 'btn btn--gold btn--sm';
      a.href = part.url || data.release_url || '#adim-1';
      a.setAttribute('data-download', '');
      if (part.name) a.setAttribute('data-part', part.name);
      a.setAttribute('rel', 'noopener');
      a.setAttribute('aria-label', (part.name || 'Parça') + ' dosyasını indir');
      a.textContent = 'İndir';
      tdAction.appendChild(a);

      tr.appendChild(tdName);
      tr.appendChild(tdSize);
      tr.appendChild(tdSha);
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    });
  }

  function renderCommands(data) {
    var parts = Array.isArray(data.parts) ? data.parts : [];
    var names = parts.map(function (p) { return (p && p.name) || ''; }).filter(Boolean);
    var file = data.file || '';
    var joined = names.join(' ');
    var winParts = names.map(function (n) { return '"' + n + '"'; }).join('+');

    setCode('mergeCmdLinux', 'cat ' + joined + ' > ' + file + '\nsha256sum ' + file);
    setCode('mergeCmdMac', 'cat ' + joined + ' > ' + file + '\nshasum -a 256 ' + file);
    setCode('mergeCmdWindows', 'cmd /c copy /b ' + winParts + ' "' + file + '"\n(Get-FileHash .\\' + file + ' -Algorithm SHA256).Hash.ToLower()');

    setCode('verifyHashLinux', 'sha256sum ' + file);
    setCode('verifySizeLinux', "stat -c '%s' " + file);
    setCode('verifyHashMac', 'shasum -a 256 ' + file);
    setCode('verifySizeMac', "stat -f '%z' " + file);
    setCode('verifyHashWindows', '(Get-FileHash .\\' + file + ' -Algorithm SHA256).Hash.ToLower()');
    setCode('verifySizeWindows', '(Get-Item .\\' + file + ').Length');

    setCode('ddCmdLinux', 'sudo dd if=' + file + ' of=/dev/sdX bs=4M status=progress oflag=sync');
    setCode('ddCmdMac', 'sudo dd if=' + file + ' of=/dev/rdiskN bs=4m');
  }

  function render(data) {
    state.data = data;

    $$('[data-bind]').forEach(function (el) {
      var key = el.getAttribute('data-bind');
      var val = bindValue(data, key);
      el.textContent = (val === null || val === undefined || val === '') ? '—' : String(val);
    });

    $$('[data-bind-href]').forEach(function (el) {
      var key = el.getAttribute('data-bind-href');
      var val = getPath(data, key);
      if (typeof val === 'string' && val) el.setAttribute('href', val);
    });

    $$('[data-release-link]').forEach(function (a) {
      if (data.release_url) a.setAttribute('href', data.release_url);
    });

    var primary = document.getElementById('downloadPrimary');
    if (primary && data.release_url) primary.setAttribute('href', data.release_url);

    var sourceNote = document.getElementById('dataSourceNote');
    if (sourceNote) {
      if (state.source === 'fallback') {
        sourceNote.hidden = false;
        sourceNote.textContent = 'data/download.json okunamadı (file:// veya ağ hatası); gömülü yedek değerler kullanılıyor.';
      } else {
        sourceNote.hidden = true;
        sourceNote.textContent = '';
      }
    }

    var parts = Array.isArray(data.parts) ? data.parts : [];
    if (parts.length && Number(data.size_bytes) > 0) {
      var sum = parts.reduce(function (acc, p) { return acc + (Number(p && p.bytes) || 0); }, 0);
      if (sum !== Number(data.size_bytes) && window.console && console.warn) {
        console.warn('download.json: parça toplamı (' + sum + ') size_bytes (' + data.size_bytes + ') değerine eşit değil.');
      }
    }

    renderParts(data);
    renderCommands(data);
    initReleaseCount(data);
  }

  function loadData() {
    var done = false;
    function useFallback(reason) {
      if (done) return;
      done = true;
      state.source = 'fallback';
      if (window.console && console.warn) console.warn('download.json kullanılamadı; gömülü yedek kullanılıyor:', reason);
      render(FALLBACK);
    }

    if (!window.fetch) { useFallback('fetch desteklenmiyor'); return; }

    fetch('data/download.json', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        if (done) return;
        if (!isValidData(json)) throw new Error('download.json şeması geçersiz');
        done = true;
        state.source = 'fetched';
        render(json);
      })
      .catch(function (err) {
        useFallback(err && err.message ? err.message : String(err));
      });
  }

  /* ------------------------------ sekmeler (klavye ok tuşları) ------------------------------ */

  function initTabs() {
    $$('[role="tablist"]').forEach(function (tablist) {
      var tabs = $$('[role="tab"]', tablist);
      if (!tabs.length) return;

      function activate(tab, focus, silent) {
        tabs.forEach(function (t) {
          var selected = t === tab;
          t.setAttribute('aria-selected', selected ? 'true' : 'false');
          t.setAttribute('tabindex', selected ? '0' : '-1');
          var panelId = t.getAttribute('aria-controls');
          var panel = panelId ? document.getElementById(panelId) : null;
          if (panel) panel.hidden = !selected;
        });
        if (focus) tab.focus();
        if (!silent) {
          var live = document.getElementById('tabLive');
          if (live) live.textContent = tab.textContent.replace(/\s+/g, ' ').trim() + ' sekmesi seçildi.';
        }
      }

      tabs.forEach(function (tab, index) {
        tab.addEventListener('click', function () { activate(tab, false, false); });
        tab.addEventListener('keydown', function (e) {
          var idx;
          switch (e.key) {
            case 'ArrowRight':
            case 'ArrowDown':
              idx = (index + 1) % tabs.length;
              break;
            case 'ArrowLeft':
            case 'ArrowUp':
              idx = (index - 1 + tabs.length) % tabs.length;
              break;
            case 'Home':
              idx = 0;
              break;
            case 'End':
              idx = tabs.length - 1;
              break;
            default:
              return;
          }
          e.preventDefault();
          activate(tabs[idx], true, false);
        });
      });

      var initial = tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0];
      activate(initial, false, true);
    });
  }

  /* ------------------------------ kopyala + aria-live ------------------------------ */

  function copyText(text) {
    return new Promise(function (resolve) {
      var finished = false;
      function finish(ok) { if (finished) return; finished = true; resolve(ok); }

      function fallback() {
        var ta = null;
        try {
          ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.top = '-1000px';
          ta.style.left = '-1000px';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          ta.setSelectionRange(0, text.length);
          var ok = document.execCommand('copy');
          document.body.removeChild(ta);
          finish(!!ok);
        } catch (e) {
          if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
          finish(false);
        }
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () { finish(true); }, fallback);
      } else {
        fallback();
      }
    });
  }

  function initCopy() {
    document.addEventListener('click', function (e) {
      var btn = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('[data-copy-target]')
        : null;
      if (!btn) return;

      var selector = btn.getAttribute('data-copy-target');
      var target = selector ? document.querySelector(selector) : null;
      if (!target) return;

      e.preventDefault();
      var text = (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
        ? target.value
        : target.textContent;
      text = String(text || '').trim();
      if (!text) return;

      if (!btn.hasAttribute('data-copy-label')) btn.setAttribute('data-copy-label', btn.textContent);
      var originalLabel = btn.getAttribute('data-copy-label');
      if (btn._copyTimer) window.clearTimeout(btn._copyTimer);

      copyText(text).then(function (ok) {
        var live = document.getElementById('copyLive');
        var compact = text.replace(/\s+/g, ' ');
        if (compact.length > 90) compact = compact.slice(0, 87) + '…';
        if (ok) {
          btn.classList.add('is-copied');
          btn.textContent = 'Kopyalandı ✓';
          if (live) live.textContent = 'Panoya kopyalandı: ' + compact;
        } else {
          btn.classList.remove('is-copied');
          btn.textContent = 'Kopyalanamadı';
          if (live) live.textContent = 'Kopyalama başarısız oldu; metni seçip elle kopyalayın.';
        }
        btn._copyTimer = window.setTimeout(function () {
          btn.classList.remove('is-copied');
          btn.textContent = originalLabel;
        }, 2200);
      });
    });
  }

  /* ------------------------------ navigasyon + adım vurgusu ------------------------------ */

  function initNav() {
    var nav = document.getElementById('siteNav');
    var toggle = $('.nav-toggle');
    var links = document.getElementById('navLinks') || $('.nav__links');

    if (nav) {
      var onScroll = function () { nav.classList.toggle('is-scrolled', window.scrollY > 8); };
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
    }

    if (toggle && links) {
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

    var stepLinks = $$('[data-step-link]');
    if (!stepLinks.length) return;
    var pairs = [];
    stepLinks.forEach(function (a) {
      var id = a.getAttribute('data-step-link');
      var el = document.getElementById(id);
      if (el) pairs.push({ link: a, el: el });
    });
    if (!pairs.length) return;

    var setActive = function (id) {
      pairs.forEach(function (p) {
        var on = p.el.id === id;
        if (on) p.link.setAttribute('aria-current', 'step');
        else p.link.removeAttribute('aria-current');
      });
    };

    pairs.forEach(function (p) {
      p.link.addEventListener('click', function () { setActive(p.el.id); });
    });

    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) setActive(entry.target.id);
      });
    }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
    pairs.forEach(function (p) { io.observe(p.el); });
  }

  /* ------------------------------ I13: gerçek indirme sayacı ------------------------------ */

  function readCountCache(key) {
    try {
      var raw = window.sessionStorage.getItem(key);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj.ts !== 'number' || typeof obj.total !== 'number' || !isFinite(obj.total) || obj.total < 0) return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function writeCountCache(key, obj) {
    try { window.sessionStorage.setItem(key, JSON.stringify(obj)); } catch (e) { /* depolama kapalı olabilir */ }
  }

  function initReleaseCount(data) {
    var els = $$('[data-release-count]');
    if (!els.length) return;

    var tag = (data && data.release_tag) || FALLBACK.release_tag;
    if (!tag) return;

    var noteEl = document.getElementById('releaseCountNote');
    var liveEl = document.getElementById('countLive');
    var cacheKey = COUNT_CACHE_PREFIX + tag;

    function paint(total, note, liveText) {
      els.forEach(function (el) { el.textContent = formatInt(total); });
      if (noteEl) noteEl.textContent = note;
      if (liveEl && liveText) liveEl.textContent = liveText;
    }

    function fail(msg) {
      els.forEach(function (el) { el.textContent = '—'; });
      if (noteEl) noteEl.textContent = msg;
      if (liveEl) liveEl.textContent = 'İndirme sayısı alınamadı. ' + msg;
    }

    var cached = readCountCache(cacheKey);
    var now = Date.now();

    if (cached && (now - cached.ts) >= 0 && (now - cached.ts) < COUNT_CACHE_TTL) {
      paint(cached.total, 'GitHub Releases API · önbellekten (10 dk)', 'GitHub sürüm indirme sayısı: ' + formatInt(cached.total) + ' (önbellek).');
      return;
    }

    if (!window.fetch) {
      if (cached) {
        paint(cached.total, 'Tarayıcı fetch desteklemiyor; son bilinen değer önbellekten.', 'GitHub sürüm indirme sayısı: ' + formatInt(cached.total) + ' (önbellek).');
      } else {
        fail('Tarayıcı fetch desteklemiyor; gerçek sayıyı sürüm sayfasında görebilirsiniz.');
      }
      return;
    }

    function handleNetworkFailure() {
      if (cached) {
        paint(cached.total, 'GitHub API’ye ulaşılamadı (ağ, istek sınırı veya sürüm henüz yayınlanmamış olabilir); son bilinen değer önbellekten.', 'GitHub API’ye ulaşılamadı; son bilinen indirme sayısı: ' + formatInt(cached.total) + '.');
      } else {
        fail('GitHub API’ye şu an ulaşılamadı (ağ, istek sınırı veya sürüm henüz yayınlanmamış olabilir). Gerçek sayı GitHub sürüm sayfasında.');
      }
    }

    var done = false;
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = window.setTimeout(function () {
      if (done) return;
      done = true;
      if (ctrl) { try { ctrl.abort(); } catch (e) { /* yok say */ } }
      handleNetworkFailure();
    }, 9000);

    var opts = {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    };
    if (ctrl) opts.signal = ctrl.signal;

    fetch(RELEASES_API + encodeURIComponent(tag), opts)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        if (done) return;
        if (!json || !Array.isArray(json.assets)) throw new Error('Geçersiz Releases yanıtı');
        var partAssets = json.assets.filter(function (a) {
          return a && typeof a.name === 'string' && /\.part-\d+/i.test(a.name);
        });
        var pool = partAssets.length ? partAssets : json.assets;
        var total = pool.reduce(function (sum, a) {
          var c = Number(a && a.download_count);
          return sum + (isFinite(c) && c > 0 ? c : 0);
        }, 0);
        done = true;
        window.clearTimeout(timer);
        writeCountCache(cacheKey, { ts: Date.now(), total: total, tag: tag });
        paint(total, 'GitHub Releases API · canlı · 10 dk önbellek', 'GitHub sürüm indirme sayısı: ' + formatInt(total) + ' (parça toplamı).');
      })
      .catch(function () {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        handleNetworkFailure();
      });
  }

  /* ------------------------------ K2: üçlü onay kapısı ------------------------------ */

  function eglenceEnabled() {
    try {
      if (window.URLSearchParams) {
        var params = new URLSearchParams(window.location.search);
        if (params.get('eglence') === '0') return false;
      } else if (/(?:^|[?&])eglence=0(?:&|$)/.test(window.location.search || '')) {
        return false;
      }
    } catch (e) {
      if (/(?:^|[?&])eglence=0(?:&|$)/.test(window.location.search || '')) return false;
    }
    try {
      if (window.localStorage && window.localStorage.getItem('dorukEglence') === '0') return false;
    } catch (e) { /* depolama erişilemezse varsayılan açık */ }
    return true;
  }

  function initGate() {
    var gate = document.getElementById('confirmGate');
    if (!gate) return;

    var dialog = $('[role="dialog"]', gate);
    var stepEl = document.getElementById('confirmGateStep');
    var titleEl = document.getElementById('confirmGateTitle');
    var descEl = document.getElementById('confirmGateDesc');
    var yesBtn = document.getElementById('confirmGateYes');
    var liveEl = document.getElementById('confirmGateLive');
    var TOTAL = 3;
    var current = 0;
    var isOpen = false;
    var lastFocus = null;
    var pendingHref = null;
    var bgNodes = [];

    function stepTitle(index) {
      var d = state.data || FALLBACK;
      if (index === 0) return 'İndirmek istiyor musunuz?';
      if (index === 1) return (d.size_human || sizeGB(d.size_bytes)) + "'ı karşılayabiliyor musunuz?";
      return 'Gerçekten mi?';
    }

    function stepDesc(index) {
      var d = state.data || FALLBACK;
      var parts = Array.isArray(d.parts) ? d.parts : [];
      if (index === 0) {
        return 'Doruk OS ' + d.version + ' için ' + parts.length + ' parçalık ISO GitHub Releases’ten indirilecek.';
      }
      if (index === 1) {
        return parts.length + ' parçanın toplamı ' + (d.size_human || sizeGB(d.size_bytes)) + ' (' + sizeGiB(d.size_bytes) + '). Disk alanınız ve bağlantınız bunu karşılıyor mu?';
      }
      return 'Son onay: üçüncü kez "Evet, devam" derseniz gerçek indirme adresine gidilecek.';
    }

    function renderStep() {
      if (stepEl) stepEl.textContent = 'Onay ' + (current + 1) + ' / ' + TOTAL;
      if (titleEl) titleEl.textContent = stepTitle(current);
      if (descEl) descEl.textContent = stepDesc(current);
      gate.setAttribute('data-step', String(current + 1));
      if (liveEl) liveEl.textContent = 'Onay ' + (current + 1) + ' / ' + TOTAL + ': ' + stepTitle(current);
    }

    function getFocusable() {
      var sel = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return $$(sel, dialog).filter(function (el) {
        return !el.hasAttribute('hidden') && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0);
      });
    }

    function openGate(link) {
      pendingHref = link.getAttribute('href');
      lastFocus = link;
      current = 0;
      renderStep();
      gate.hidden = false;
      isOpen = true;
      document.body.classList.add('gate-open');
      bgNodes = [document.querySelector('header'), document.querySelector('main'), document.querySelector('footer')].filter(Boolean);
      bgNodes.forEach(function (el) {
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
      });
      window.setTimeout(function () {
        if (!isOpen) return;
        if (yesBtn) yesBtn.focus();
        else if (dialog) dialog.focus();
      }, 0);
    }

    function closeGate(restoreFocus) {
      if (!isOpen) return;
      gate.hidden = true;
      isOpen = false;
      document.body.classList.remove('gate-open');
      bgNodes.forEach(function (el) {
        el.removeAttribute('inert');
        el.removeAttribute('aria-hidden');
      });
      bgNodes = [];
      current = 0;
      pendingHref = null;
      if (restoreFocus && lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus(); } catch (e) { /* yok say */ }
      }
      lastFocus = null;
    }

    function confirmStep() {
      if (current < TOTAL - 1) {
        current += 1;
        renderStep();
        if (yesBtn) yesBtn.focus();
        return;
      }
      var href = pendingHref;
      closeGate(false);
      if (href) {
        try { window.location.assign(href); } catch (e) { window.location.href = href; }
      }
    }

    document.addEventListener('click', function (e) {
      var link = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('a[data-download]')
        : null;
      if (!link) return;
      if (e.defaultPrevented) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var href = link.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      if (!eglenceEnabled()) return;
      e.preventDefault();
      openGate(link);
    });

    gate.addEventListener('click', function (e) {
      var target = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('[data-gate-confirm], [data-gate-cancel]')
        : null;
      if (!target) return;
      e.preventDefault();
      if (target.hasAttribute('data-gate-confirm')) confirmStep();
      else closeGate(true);
    });

    document.addEventListener('keydown', function (e) {
      if (!isOpen) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        closeGate(true);
        return;
      }
      if (e.key === 'Tab') {
        var items = getFocusable();
        if (!items.length) {
          e.preventDefault();
          if (dialog) dialog.focus();
          return;
        }
        var first = items[0];
        var last = items[items.length - 1];
        var active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !dialog.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  function boot() {
    initNav();
    initTabs();
    initCopy();
    initGate();
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
