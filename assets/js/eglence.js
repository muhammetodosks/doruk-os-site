/* ============================================================
   Doruk OS 2.1 — K1 Israrlı İpucu Balonu + Sıkıcı mod istemcisi
   Sahiplik: D14 dev-web-eglence
   - Varsayılan AÇIK. Kapatma: URL'de ?eglence=0 veya
     localStorage.dorukEglence === "0".
   - Her 25 sn'de sağ altta 5 sn görünen, kapatma düğmesi olmayan
     erişilebilir bir balon (role=status, aria-live=polite).
   - Global API: window.DorukEglence = { aktif, kapat, ac, durum, toggle }.
   - Eglence kapalıysa balon ve zamanlayıcı HİÇ oluşturulmaz.
   ============================================================ */
(function () {
  'use strict';

  if (window.DorukEglence && typeof window.DorukEglence.aktif === 'function') {
    return;
  }

  var STORAGE_KEY = 'dorukEglence';
  var BALON_ID = 'doruk-eglence-balon';
  var DUYURU_ID = 'doruk-eglence-duyuru';
  var BALON_METNI = 'ISO hazır! 6,74 GB, 4 parça 😉';
  var GORUNME_ARALIGI_MS = 25000; /* her 25 saniyede bir */
  var BALON_SURE_MS = 5000;        /* 5 saniye görünür */

  var bellekDepo = null;
  var gosterimTimer = null;
  var gizlemeTimer = null;
  var balonEl = null;

  /* ------------------------- durum / depolama ------------------------- */

  function urlEglenceKapali() {
    try {
      var loc = window.location;
      if (!loc) return false;
      var arama = '';
      if (typeof loc.search === 'string') {
        arama = loc.search;
      } else if (typeof loc.href === 'string') {
        var q = loc.href.indexOf('?');
        if (q !== -1) {
          arama = loc.href.slice(q); /* '?eglence=0...' */
        }
      }
      if (!arama && typeof loc.href === 'string') {
        var q2 = loc.href.indexOf('?');
        if (q2 !== -1) {
          arama = loc.href.slice(q2).split('#')[0];
        }
      }
      return /(?:^|[?&])eglence=0(?:&|$)/.test(arama.replace(/#.*$/, ''));
    } catch (e) {
      return false;
    }
  }

  function depoOku() {
    try {
      var deger = window.localStorage.getItem(STORAGE_KEY);
      return typeof deger === 'string' ? deger : null;
    } catch (e) {
      return bellekDepo;
    }
  }

  function depoYaz(deger) {
    bellekDepo = deger;
    try {
      window.localStorage.setItem(STORAGE_KEY, deger);
    } catch (e) {
      /* localStorage yok/erişilemez (ör. gizli mod) — bellek yedeği yeterli */
    }
  }

  function hesaplaAktif() {
    if (urlEglenceKapali()) return false;
    return depoOku() !== '0';
  }

  var aktifMi = hesaplaAktif();

  /* URL'deki eglence=0 parametresini kaldır (ac() için en iyi çaba). */
  function urlParametresiniKaldir() {
    try {
      if (typeof window.URL !== 'function' || !window.location || !window.history ||
          typeof window.history.replaceState !== 'function') {
        return;
      }
      var u = new window.URL(window.location.href);
      if (u.searchParams.get('eglence') === '0') {
        u.searchParams.delete('eglence');
        var yeni = u.pathname + u.search + u.hash;
        window.history.replaceState(window.history.state, '', yeni);
      }
    } catch (e) {
      /* sessizce geç: durum bellekte güncel kalır */
    }
  }

  /* ------------------------- DOM yardımcıları ------------------------- */

  function kokEleman() {
    return document && (document.body || document.documentElement);
  }

  function etiketGuncelle(dugme) {
    if (!dugme || typeof dugme.setAttribute !== 'function') return;
    /* Sıkıcı mod açık = eğlence kapalı */
    dugme.setAttribute('aria-pressed', aktifMi ? 'false' : 'true');
    dugme.textContent = 'Sıkıcı mod: ' + (aktifMi ? 'kapalı' : 'açık');
  }

  function dugmeBagla(dugme) {
    if (!dugme || dugme.__dorukEglenceBagli) return;
    dugme.__dorukEglenceBagli = true;
    if (typeof dugme.addEventListener === 'function') {
      dugme.addEventListener('click', function (olay) {
        if (olay && typeof olay.preventDefault === 'function') {
          olay.preventDefault();
        }
        toggle();
      });
    }
  }

  function dugmeleriGuncelle() {
    if (!document || typeof document.querySelectorAll !== 'function') return;
    var dugmeler = document.querySelectorAll('[data-eglence-toggle]');
    for (var i = 0; i < dugmeler.length; i++) {
      dugmeBagla(dugmeler[i]);
      etiketGuncelle(dugmeler[i]);
    }
  }

  function duyur(metin) {
    var kok = kokEleman();
    if (!kok || typeof document.createElement !== 'function') return;
    var bolge = document.getElementById(DUYURU_ID);
    if (!bolge) {
      bolge = document.createElement('div');
      bolge.id = DUYURU_ID;
      bolge.className = 'doruk-eglence-duyuru';
      bolge.setAttribute('role', 'status');
      bolge.setAttribute('aria-live', 'polite');
      bolge.setAttribute('aria-atomic', 'true');
      kok.appendChild(bolge);
    }
    bolge.textContent = metin;
  }

  function durumYansit(duyurulsun) {
    if (document && document.documentElement && typeof document.documentElement.setAttribute === 'function') {
      document.documentElement.setAttribute('data-eglence', aktifMi ? '1' : '0');
    }
    dugmeleriGuncelle();
    if (duyurulsun) {
      duyur('Sıkıcı mod ' + (aktifMi ? 'kapalı' : 'açık'));
    }
  }

  function olayYayinla() {
    try {
      var detay = { aktif: aktifMi, sikici: !aktifMi };
      if (typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('doruk-eglence-degisim', { detail: detay }));
      } else if (document && typeof document.createEvent === 'function') {
        var ev = document.createEvent('CustomEvent');
        ev.initCustomEvent('doruk-eglence-degisim', false, false, detay);
        window.dispatchEvent(ev);
      }
    } catch (e) {
      /* olay yayını isteğe bağlıdır */
    }
  }

  /* ------------------------- balon + zamanlayıcılar ------------------------- */

  function balonKaldir() {
    if (gizlemeTimer !== null) {
      window.clearTimeout(gizlemeTimer);
      gizlemeTimer = null;
    }
    if (balonEl && balonEl.parentNode) {
      balonEl.parentNode.removeChild(balonEl);
    } else if (typeof document !== 'undefined' && document && typeof document.getElementById === 'function') {
      var varOlan = document.getElementById(BALON_ID);
      if (varOlan && varOlan.parentNode) {
        varOlan.parentNode.removeChild(varOlan);
      }
    }
    balonEl = null;
  }

  function zamanlayicilariDurdur() {
    if (gosterimTimer !== null) {
      window.clearInterval(gosterimTimer);
      gosterimTimer = null;
    }
    if (gizlemeTimer !== null) {
      window.clearTimeout(gizlemeTimer);
      gizlemeTimer = null;
    }
  }

  function balonGoster() {
    if (!aktifMi) return;
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return;
    var kok = kokEleman();
    if (!kok) return;

    /* Varsa eskiyi kaldır; aynı anda tek balon. */
    if (balonEl && balonEl.parentNode) {
      balonEl.parentNode.removeChild(balonEl);
    } else if (typeof document.getElementById === 'function') {
      var eski = document.getElementById(BALON_ID);
      if (eski && eski.parentNode) eski.parentNode.removeChild(eski);
    }

    var el = document.createElement('div');
    el.id = BALON_ID;
    el.className = 'doruk-eglence-balon';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-atomic', 'true');
    el.textContent = BALON_METNI;
    /* Kapatma düğmesi bilinçli olarak yoktur. Odak çalınmaz. */
    kok.appendChild(el);
    balonEl = el;

    if (gizlemeTimer !== null) {
      window.clearTimeout(gizlemeTimer);
    }
    gizlemeTimer = window.setTimeout(function () {
      gizlemeTimer = null;
      balonKaldir();
    }, BALON_SURE_MS);
  }

  function sayacBaslat() {
    if (!aktifMi) return;
    if (gosterimTimer !== null) return; /* zaten çalışıyor */
    gosterimTimer = window.setInterval(function () {
      if (!aktifMi) return;
      balonGoster();
    }, GORUNME_ARALIGI_MS);
  }

  function temizle() {
    zamanlayicilariDurdur();
    balonKaldir();
  }

  /* ------------------------- genel API ------------------------- */

  function kapat() {
    aktifMi = false;
    depoYaz('0');
    zamanlayicilariDurdur();
    balonKaldir();
    durumYansit(true);
    olayYayinla();
    return aktifMi;
  }

  function ac() {
    aktifMi = true;
    depoYaz('1');
    urlParametresiniKaldir();
    durumYansit(true);
    if (typeof window !== 'undefined') {
      if (gosterimTimer === null) {
        sayacBaslat();
      }
    }
    olayYayinla();
    return aktifMi;
  }

  function toggle() {
    return aktifMi ? kapat() : ac();
  }

  function durum() {
    return {
      aktif: aktifMi,
      eglence: aktifMi,
      sikiciMod: !aktifMi,
      mod: aktifMi ? 'eglence' : 'sikici',
      balonGorunur: !!(balonEl && balonEl.parentNode),
      metin: 'Sıkıcı mod: ' + (aktifMi ? 'kapalı' : 'açık')
    };
  }

  var api = {
    aktif: function () { return aktifMi; },
    kapat: kapat,
    ac: ac,
    durum: durum,
    toggle: toggle
  };

  if (typeof Object.freeze === 'function') {
    Object.freeze(api);
  }
  window.DorukEglence = api;

  /* ------------------------- başlatma / temizlik ------------------------- */

  var baslatildi = false;

  function baslat() {
    if (baslatildi) return;
    baslatildi = true;

    durumYansit(false);

    if (aktifMi) {
      sayacBaslat();
    } else {
      /* Eglence kapalıysa balon/zamanlayıcı hiç oluşturulmaz. */
      zamanlayicilariDurdur();
      balonKaldir();
    }

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', temizle);
      window.addEventListener('beforeunload', temizle);
      window.addEventListener('pageshow', function (olay) {
        if (olay && olay.persisted && aktifMi) {
          sayacBaslat();
        }
      });
      window.addEventListener('storage', function (olay) {
        if (!olay || olay.key !== STORAGE_KEY) return;
        if (olay.newValue === '0') {
          if (aktifMi) kapat();
        } else {
          if (!aktifMi) ac();
        }
      });
    }
  }

  if (typeof document === 'undefined' || !document) {
    return;
  }

  if (document.readyState === 'loading' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', baslat);
  } else {
    baslat();
  }
})();
