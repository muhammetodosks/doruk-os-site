/* ============================================================
   Doruk OS — yorum filtresi
   Türkçe/İngilizce yasaklı ifadeler, bağlantı ve küfür engeli.
   Tarayıcıda window.DorukFilter, Node'da module.exports olarak çalışır.
   ============================================================ */
(function (global) {
  'use strict';

  /* Görünen etiket + normalize edilmiş eşleşme metni.
     "doruk" bilinçli olarak yok: tek başına marka adı yasak değil,
     taklit girişimleri zaten admin/yönetici/moderatör/root ile yakalanır. */
  var TERMS = [
    ['admin', 'admin'],
    ['yönetici', 'yonetici'],
    ['moderatör', 'moderator'],
    ['root', 'root'],
    ['sistem yöneticisi', 'sistem yoneticisi'],
    ['şifre', 'sifre'],
    ['hack', 'hack'],
    ['exploit', 'exploit'],
    ['sql', 'sql'],
    ['xss', 'xss'],
    ['reklam', 'reklam'],
    ['sponsor', 'sponsor'],
    ['satın al', 'satin al'],
    ['kumar', 'kumar'],
    ['bahis', 'bahis'],
    ['porn', 'porn'],
    ['ubuntu', 'ubuntu'],
    ['canonical', 'canonical'],
    ['microsoft', 'microsoft'],
    ['google', 'google'],
    ['apple', 'apple'],
    ['snap', 'snap'],
    ['flatpak', 'flatpak'],
    ['gnome', 'gnome'],
    ['kde', 'kde'],
    ['linux', 'linux']
  ];

  var PROFANITY = [
    ['amk', 'amk'],
    ['amq', 'amq'],
    ['orospu', 'orospu'],
    ['siktir', 'siktir'],
    ['sikik', 'sikik'],
    ['piç', 'pic'],
    ['göt', 'got'],
    ['yarrak', 'yarrak'],
    ['kahpe', 'kahpe'],
    ['pezevenk', 'pezevenk'],
    ['fahişe', 'fahise'],
    ['şerefsiz', 'serefsiz']
  ];

  var LINK_LABEL = 'https:// / www.';

  /* Türkçe büyük/küçük harf ve aksan duyarsız normalizasyon. */
  function normalize(input) {
    if (input == null) return '';
    var s = String(input);

    /* Türkçeye özgü harfleri ASCII karşılıklarına indir (I/İ ayrımı dahil). */
    s = s
      .replace(/[İIı]/g, 'i')
      .replace(/[Şş]/g, 's')
      .replace(/[Ğğ]/g, 'g')
      .replace(/[Üü]/g, 'u')
      .replace(/[Öö]/g, 'o')
      .replace(/[Çç]/g, 'c')
      .replace(/[Ââ]/g, 'a')
      .replace(/[Îî]/g, 'i');

    s = s.toLowerCase();

    /* Kalan birleşik işaretleri at. */
    if (s.normalize) {
      s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    /* Görünmez karakterler, sıfır genişlikli boşluklar. */
    s = s.replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '');

    return s.replace(/\s+/g, ' ').trim();
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  var COMPILED = TERMS.concat(PROFANITY).map(function (pair) {
    return {
      label: pair[0],
      re: new RegExp('(^|[^a-z0-9])' + escapeRe(pair[1]), 'i')
    };
  });

  /**
   * Metni denetler.
   * @returns {{ok: boolean, word?: string}}
   */
  function check(input) {
    var raw = String(input == null ? '' : input);

    if (/https?:\/\//i.test(raw) || /(^|[\s.])www\./i.test(raw) || /\b[a-z0-9-]+\.(com|net|org|io|dev|tr)\b/i.test(raw)) {
      return { ok: false, word: LINK_LABEL };
    }

    var n = normalize(raw);
    if (!n) return { ok: true };

    for (var i = 0; i < COMPILED.length; i++) {
      if (COMPILED[i].re.test(n)) {
        return { ok: false, word: COMPILED[i].label };
      }
    }

    return { ok: true };
  }

  var api = { check: check, normalize: normalize, terms: TERMS, profanity: PROFANITY };
  global.DorukFilter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
