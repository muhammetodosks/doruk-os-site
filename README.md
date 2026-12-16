# Doruk OS — web sitesi ve wiki (v2)

Saf statik site: **derleme adımı yok**. HTML + CSS + JS olduğu gibi yayınlanır.
Animasyon için GSAP + ScrollTrigger (jsDelivr CDN); başka kütüphane yoktur.

```
web/
├── index.html              açılış örtüsü, hero, özellikler, 7 kareli galeri,
│                           indirme, wiki önizleme, SSS
├── wiki.html               tek sayfa wiki + hash yönlendirme + 66 yorum
├── 404.html                özel hata sayfası
├── robots.txt / sitemap.xml / .nojekyll
├── data/updates.json       6 wiki kaydı (kaynak veri)
├── assets/
│   ├── css/style.css       8pt ızgara, koyu tema + altın, tüm bileşenler
│   ├── js/main.js          splash, sayaç, galeri/lightbox, scrollspy, reveal
│   ├── js/wiki.js          kayıtlar, hash routing, yorumlar, oylar
│   ├── js/comment-filter.js  yasaklı ifade / bağlantı / küfür filtresi
│   ├── favicon.svg
│   └── og-cover.svg|png    sosyal kart (1200×630)
└── screenshots/            01-boot … 07-doruk-info (bkz. README orada)
```

## v2'de ne değişti

| Konu | v2 |
|---|---|
| Açılış | Tam ekran splash: logo çizimi + isim + ilerleme çubuğu, ~1,55 sn, **Atla** düğmesi ve Esc/Enter. `prefers-reduced-motion` → hiç gösterilmez. |
| Sayaç | Hedef **10.000+ indirme**; splash bitince GSAP sayım animasyonu. |
| Galeri | 7 kare (`01-boot` … `07-doruk-info`), başlık + açıklama, lightbox + ok tuşları. Dosya yoksa kart hiç oluşturulmaz (kırık görsel yok). |
| Yorumlar | 66 gömülü demo yorum + ziyaretçi yorumları (localStorage), “faydalı” oyu, silme, Türkçe hata mesajlı yasaklı ifade filtresi. |
| Navigasyon | Sticky nav + IntersectionObserver ile aktif bölüm vurgusu, mobil menü, bölüm geçiş çizgileri. |
| Tipografi | Inter/system, daha sıkı başlık letter-spacing, tablo rakamları, 8pt aralık ölçeği. |

## Yerelde çalıştırma

```bash
cd web
python3 -m http.server 8000
# http://localhost:8000/
```

`data/updates.json` `fetch` ile okunur; dosyayı çift tıklayarak açmak çalışmaz.

### Doğrulama komutları

```bash
node --check assets/js/main.js
node --check assets/js/wiki.js
node --check assets/js/comment-filter.js
python3 -c "import json;json.load(open('data/updates.json'))"

# yorum dağılımı (66)
python3 - <<'PY'
import re,json
s=open('wiki.html',encoding='utf-8').read()
m=re.search(r'window\.DORUK_YORUMLAR\s*=\s*(\{.*?\n\});', s, re.S) or re.search(r'window\.DORUK_YORUMLAR\s*=\s*(\{.*\});', s, re.S)
d=json.loads(m.group(1))
for k,v in d.items(): print(k, len(v))
print('toplam', sum(len(v) for v in d.values()))
PY
```

Filtre testi (Node):

```bash
node -e "const f=require('./assets/js/comment-filter.js');
console.log(f.check('Şifremi unuttum')); console.log(f.check('Kurulum kolaydı'));"
```

## Yayınlama (GitHub Pages)

Depo **muhammetodosks/doruk-os-site** zaten var; Pages `main` / kök dizinden yayınlanıyor:
<https://muhammetodosks.github.io/doruk-os-site/>

Bu sürümde **commit atılmadı** (yayını lider yapıyor). Yayın adımları:

```bash
cd /mnt/anka/apexos/web
git status                 # v2 değişikliklerini gör
git add -A
git commit -m "Site v2: splash, 10.000+ sayaç, 7 kareli galeri, 66 yorum + filtre"
git push origin main
```

Pages, `main` dalına gelen push'tan sonra kendiliğinden derlenir (legacy build, `.nojekyll` var).
Yeni depo oluşturmak gerekirse:

```bash
gh repo create muhammetodosks/doruk-os-site --public --source=. --remote=origin --push
gh api -X POST repos/muhammetodosks/doruk-os-site/pages \
  -f 'source[branch]=main' -f 'source[path]=/'
```

### ISO bağlantısı

`assets/js/main.js` → `SITE.downloadUrl` tüm “İndir” butonlarını besler (`indir.html`).
ISO 6,74 GB olduğundan depoya/Pages'e konamaz: GitHub Releases `v2.1` altında 1700 MiB
sınırıyla 4 parça (`doruk-os-2.1-amd64.iso.part-01..04`) olarak yayınlanır.
Tek doğruluk kaynağı `data/download.json`; parça/boyut/sha256 değerleri oradan gelir.

## İndirme sayacı

| Değişken | Değer |
|---|---|
| `counterBase` | `10000` (hedef; hiçbir servise ulaşılamazsa gösterilen) |
| `fallbackRead/Up` | `https://abacus.jasoncameron.dev/{get,hit}/doruk-os/downloads` (gerçek sayaç, 10.000'e seed edildi) |
| `counterRead/Up` | counterapi.dev v1 (belge uyumu; v1 artık `410 deprecated`) |

Sıra: abacus → counterapi → 10.000 taban. “İndir” tıklaması oturum başına bir kez artırır
(`sessionStorage: doruk-counted`). Görünen değer `max(10000, sayaç)` ve “10.000+” biçiminde.
Sayaç yönetimi (seed/sıfırlama) için yönetici anahtarı repoda tutulmaz; liderde.

## Yorumlar

### Demo veri (gömülü)

`wiki.html` içindeki `window.DORUK_YORUMLAR` dizisi 66 yorum taşır:

| Kayıt | Yorum |
|---|---|
| 2.0 (en yeni) | 19 |
| 1.0 | 12 |
| kurulum | 11 |
| sss | 9 |
| yol-haritası | 8 |
| sürüm-dogrulama | 7 |

Yorumlar farklı isim/takma ad, uzunluk ve tonlarda (kısa tepki, deneyim, soru, teşekkür,
hafif eleştiri) ve 1–3 “faydalı” oyuyla gelir. Her kayıt kendi anahtarını kullanır:
`doruk-os/<id>`.

### Filtre

`assets/js/comment-filter.js`; ad ve yorum alanlarına uygulanır.
Türkçe karakter ve büyük/küçük harf duyarsızdır (`ŞİFRE` = `şifre`).

- Yönetici/rol: admin, yönetici, moderatör, root, sistem yöneticisi
- Güvenlik/spam: şifre, hack, exploit, sql, xss, reklam, sponsor, satın al, kumar, bahis, porn
- Marka/şirket: ubuntu, canonical, microsoft, google, apple, snap, flatpak, gnome, kde, linux
- Bağlantı: `https?://`, `www.`, çıplak alan adı (`.com/.net/.org/.io/.dev/.tr`)
- Kısa küfür listesi (amk, orospu, siktir, piç, …)

`doruk` tek başına yasak değil (marka adı); taklit girişimleri admin/yönetici/moderatör/root
ile yakalanır. Engellenince alanın altında **“Bu ifade kullanılamaz: &lt;kelime&gt;”** yazar,
`aria-invalid` işaretlenir ve odak o alana gider. Yorum eklenince `localStorage`
(`doruk-yorum-v1:<id>`) ve “Yorumlar (yerel demo)” rozeti görünür.

### giscus (gerçek yorumlar)

`wiki.html` sonundaki `#giscusConfig` alanına `data-repo-id` ve `data-category-id` yazın
(değerler <https://giscus.app> üzerinden alınır; depoda Discussions ve “Yorumlar”
kategorisi açık olmalı). Değerler boş/yer tutucuysa ya da giscus yüklenemezse otomatik
olarak yerel demo moduna düşer. Term eşlemesi `specific` + `doruk-os/<id>`.

## Galeri ve ekran görüntüleri

Beklenen dosyalar (hepsi `screenshots/` içinde):

| Dosya | Başlık |
|---|---|
| `01-boot.png` | Önyükleme menüsü |
| `02-gdm.png` | Giriş ekranı |
| `03-firstboot.png` | İlk açılış |
| `04-desktop.png` | Masaüstü |
| `05-magaza.png` | Doruk Mağaza |
| `06-terminal.png` | Terminal |
| `07-doruk-info.png` | Hakkında |

`main.js` dosyaları yoklar; **olmayan kart hiç oluşturulmaz**. Şu an eski
`01-desktop.png` yalnızca “İlk açılış” karesi için yedek olarak kullanılır; gerçek
`03-firstboot.png` gelince o kullanılır. Sahte/temsilî görsel üretilmez.

## Erişilebilirlik ve hareket

- Semantik başlıklar, `aria-expanded/controls`, klavye ile tam gezinme, `:focus-visible`,
  `skip-link`, `dialog` lightbox (ok tuşları + Esc), form alanlarında `aria-invalid` ve
  `role="alert"` hata metinleri.
- Splash açıkken `main` ve `nav` `inert`; “Atla” düğmesi ve Esc/Enter ile çıkış.
- `prefers-reduced-motion: reduce`: splash hiç gösterilmez, GSAP animasyonları atlanır,
  içerik doğrudan görünür, parçacıklar kapalı.
- GSAP CDN'e ulaşılamazsa site tam işlevli kalır (splash 1,2 sn sonra kendini kapatır).

## Bilinen sınırlar

- ISO ve gerçek ekran görüntüleri depoda yok; ikisi de dışarıdan gelir.
- Yorumlar giscus yapılandırılana kadar yerel demodur (cihaz başına; 200 yorum sınırı).
- counterapi v1 kullanımdan kaldırıldığı için gerçek sayaç abacus üzerinde; servis kapanırsa
  10.000+ tabanı gösterilir.
- `og:image` PNG'dir; X/Twitter önbelleği eski kartı bir süre gösterebilir.

## Lisans / marka notu

Site içeriği Doruk OS projesine aittir. Ubuntu ve Canonical, Canonical Ltd.'nin tescilli
markalarıdır; Doruk OS bağımsız bir projedir ve Canonical tarafından onaylanmamıştır.
