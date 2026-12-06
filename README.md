# Doruk OS — web sitesi ve wiki

Saf statik site: **derleme adımı yok**. HTML + CSS + JS dosyaları olduğu gibi yayınlanır.
Animasyon için GSAP + ScrollTrigger (jsDelivr CDN) kullanılır; başka kütüphane yoktur.

```
web/
├── index.html              ana sayfa (hero, özellikler, galeri, indirme, wiki önizleme, SSS)
├── wiki.html               tek sayfa wiki + hash yönlendirme + yorumlar
├── 404.html                özel hata sayfası (GitHub Pages otomatik kullanır)
├── robots.txt
├── sitemap.xml
├── .nojekyll               GitHub Pages'in Jekyll'i atlaması için
├── data/
│   └── updates.json        tüm wiki kayıtları (kaynak veri)
├── assets/
│   ├── css/style.css
│   ├── js/main.js          gezinme, sayaç, galeri/lightbox, GSAP animasyonları
│   ├── js/wiki.js          kayıt listesi, hash yönlendirme, yorumlar (giscus/yerel)
│   ├── favicon.svg
│   └── og-cover.svg        sosyal medya kartı (1200×630)
└── screenshots/
    └── README.md           01-desktop.png … 05-kurulum.png buraya
```

## Yerelde çalıştırma

`data/updates.json` `fetch` ile okunduğu için dosyayı çift tıklayarak açmak çalışmaz
(tarayıcı `file://` isteklerini engeller). Bir sunucu kullanın:

```bash
cd web
python3 -m http.server 8000
# http://localhost:8000/
```

Hızlı kontrol:

```bash
node --check assets/js/main.js
node --check assets/js/wiki.js
python3 -c "import json;json.load(open('data/updates.json'))"
curl -s -o /dev/null -w '%{http_code} /\n'  http://localhost:8000/
curl -s -o /dev/null -w '%{http_code} /wiki.html\n' http://localhost:8000/wiki.html
curl -s -o /dev/null -w '%{http_code} /404.html\n'  http://localhost:8000/404.html
```

## Yayınlama (GitHub Pages)

Depo adı: **muhammetodosks/doruk-os-site** (site kökü `web/` klasörü).

### 1. Depoyu oluştur ve ilk push

```bash
cd /mnt/anka/apexos/web
git init
git add .
git commit -m "Doruk OS sitesi: ana sayfa, wiki, yorumlar"
git branch -M main
gh repo create muhammetodosks/doruk-os-site --public --source=. --remote=origin --push
```

Depo zaten varsa:

```bash
git remote add origin https://github.com/muhammetodosks/doruk-os-site.git
git push -u origin main
```

### 2. Pages'i aç

```bash
gh api -X POST repos/muhammetodosks/doruk-os-site/pages \
  -f 'source[branch]=main' -f 'source[path]=/'
```

veya arayüzden: **Settings → Pages → Source: Deploy from a branch → main / (root)**.

Birkaç dakika sonra: <https://muhammetodosks.github.io/doruk-os-site/>

> Kök dizinde `.nojekyll` var; alt çizgiyle başlayan dosya/klasörler de sorunsuz servis edilir.
> Tüm bağlantılar göreli (`assets/...`, `wiki.html`), bu yüzden alt dizinde yayınlanmak üzere hazır.

### 3. Özel alan adı (opsiyonel)

`Settings → Pages → Custom domain` üzerinden ekleyin, repoya `CNAME` dosyası koyun.
`index.html` / `wiki.html` içindeki `og:url` ve `canonical` değerlerini yeni adrese göre güncelleyin.

## ISO bağlantısı

`assets/js/main.js` dosyasının başındaki `SITE.downloadUrl` değişkeni tüm "İndir"
butonlarını besler (şu an sürümler sayfasına gider).

ISO **6,73 GB** olduğu için GitHub deposuna veya Pages'e konamaz (dosya başına 100 MB,
Git LFS kotalı). İki seçenek:

1. **GitHub Releases** — tek dosya limiti 2 GB; 6,73 GB'lık imajı 2 GB'lık parçalara
   bölüp (`split -b 1900M`) yükleyin, kurulum rehberine birleştirme adımını ekleyin.
2. **Harici sunucu / CDN** — ISO'yu oraya koyun, `downloadUrl`'i doğrudan dosya
   bağlantısıyla değiştirin:

```js
downloadUrl: 'https://mirror.ornek.com/doruk-os/doruk-os-2.0-amd64.iso',
```

`sha256` ve boyut metinleri `index.html` ile `data/updates.json` (kayıt: `surum-dogrulama`)
içinde sabittir; imajı yeniden derlerseniz ikisini de güncelleyin.

## İndirme sayacı

`assets/js/main.js` başındaki yapılandırma:

| Değişken | Değer | Not |
|---|---|---|
| `counterRead` | `https://api.counterapi.dev/v1/doruk-os/downloads` | Görevde istenen servis |
| `counterUp` | `.../downloads/up` | Artırım |
| `fallbackRead` | `https://abacus.jasoncameron.dev/get/doruk-os/downloads` | Yedek (gerçek sayaç) |
| `fallbackUp` | `https://abacus.jasoncameron.dev/hit/doruk-os/downloads` | Yedek artırım |
| `counterBase` | `5000` | Hiçbir servise ulaşılamazsa gösterilen taban |

**Önemli:** counterapi.dev **v1 artık kullanımdan kaldırıldı** ve `410 deprecated`
döndürüyor (Aralık 2026'da doğrulandı). Bu yüzden kod sırayla dener:
`abacus → counterapi v1 → 5.000 taban`. Çalışan servis önce çağrılır ki tarayıcı
konsolu gereksiz 410 hatasıyla dolmasın. Abacus sayaç anahtarı
`doruk-os/downloads` olarak **5.000 değeriyle başlatıldı**; ilk ziyaretçi
tıklamasından itibaren gerçek değer görünür. counterapi.dev'i v2 + ücretsiz
anahtarla kullanmak isterseniz sırayı değiştirip `fetchJson`'a
`Authorization: Bearer <token>` başlığını ekleyin.

Davranış: sayfa açılışında sayaç okunur; tüm servisler hata verirse **5.000+** gösterilir.
"İndir" butonuna basıldığında `up`/`hit` çağrısı yapılır, **oturum başına yalnızca bir kez**
(`sessionStorage: doruk-counted`). Görünen değer `max(5000, sayaç)` olarak biçimlenir.

Sayaç sıfırlama / seed (abacus yönetim anahtarı yalnızca kurulumda gerekir):

```bash
curl -X POST "https://abacus.jasoncameron.dev/set/doruk-os/downloads?value=5000&token=<ADMIN_KEY>"
```

> `/update` uç noktası değeri **ekler**, `/set` mutlak değer yazar. counterapi.dev v2'ye
> geçmek isterseniz ücretsiz anahtar alıp `Authorization: Bearer <token>` başlığını
> `fetchJson` çağrısına eklemeniz gerekir; v1 anahtarsızdı.

## Yorumlar

İki mod var, otomatik seçilir:

### A) giscus (gerçek yorumlar, GitHub Discussions)

`wiki.html` sonundaki yapılandırma bloğu:

```html
<div id="giscusConfig"
     hidden
     data-repo="muhammetodosks/doruk-os-site"
     data-repo-id="REPO_ID_BURAYA"
     data-category="Yorumlar"
     data-category-id="CATEGORY_ID_BURAYA"
     data-mapping="specific"></div>
```

1. Depoda **Settings → General → Features → Discussions** açın.
2. **Discussions → kategoriler** bölümünde `Yorumlar` adlı bir kategori oluşturun
   (tip: *Announcements* veya *Open*; yorum yazılabilmesi için kilitli olmamalı).
3. <https://giscus.app> adresine depo adını yazın; sayfa size `data-repo-id` ve
   `data-category-id` değerlerini verir.
4. Bu iki değeri yukarıdaki `data-*` alanlarına yapıştırın.
5. giscus GitHub App'ini depoya kurun (giscus.app yönlendirir).

Term eşlemesi `specific` + `data-term="doruk-os/<kayıt-id>"`; yani **her kayıt kendi
tartışma başlığını** alır (`doruk-os/2-0`, `doruk-os/kurulum`, …). Eski bir kaydın
kimliğini değiştirirseniz yorumları da yeni başlığa taşımanız gerekir.

### B) yerel demo (otomatik yedek)

`repo-id` / `category-id` boş veya `REPO_ID_BURAYA` gibiyse, ya da giscus betiği
yüklenemezse: ad + yorum + zaman bilgisiyle çalışan, `localStorage` tabanlı yorumlar
devreye girer. Arayüzde **"Yorumlar (yerel demo)"** rozeti ve açıklama görünür.
Anahtar: `doruk-yorum-v1:<kayıt-id>`. Yorumlar yalnızca o tarayıcıda kalır.

## Wiki'ye kayıt eklemek

`data/updates.json` bir dizidir; her nesne:

```json
{
  "id": "2-1",
  "tarih": "2027-01-15",
  "baslik": "Doruk OS 2.1",
  "ozet": "Kısa özet (kartta görünür).",
  "etiketler": ["2.1", "düzeltme"],
  "icerik_html": "<p>Serbest HTML. <code>kod</code>, <ul>, <table> kullanılabilir.</p>"
}
```

- `id` URL'ye girer: `wiki.html#/kayit/2-1` → yorum anahtarı `doruk-os/2-1`.
- Sıra korunur; en yeni kaydı en üste koyun.
- Filtre çipleri `wiki.html` içinde sabittir; yeni bir etiket eklediğinizde bir
  `<button class="chip" data-filter="...">` de ekleyin.

## Ekran görüntüleri

`screenshots/01-desktop.png` … `05-kurulum.png` dosyalarını klasöre bırakın; `main.js`
sayfa açılışında dosyaları yoklar, bulunanları galeriye ve lightbox'a bağlar.
Dosya yoksa nazik "yakında" kartı kalır. **Sahte/temsilî görsel üretilmez.**

## Erişilebilirlik ve hareket

- Semantik başlık hiyerarşisi, `aria-expanded` / `aria-controls` akordeonları,
  klavye ile tam gezinme, `:focus-visible` altın halka, `skip-link`.
- Lightbox `<dialog>` + ok tuşları + Esc.
- `prefers-reduced-motion: reduce` → GSAP animasyonları atlanır, içerik doğrudan görünür,
  parçacıklar kapanır, CSS geçişleri sıfırlanır.
- GSAP CDN'e ulaşılamazsa site tam işlevli kalır (içerik gizlenmez).

## Bilinen sınırlar

- ISO ve ekran görüntüleri depoda yok; ikisi de yukarıdaki adımlarla dışarıdan gelir.
- Yorumlar giscus yapılandırılana kadar yerel demodur (cihaz başına).
- Sayaç tek bir ücretsiz servise bağlı; servis kapanırsa 5.000+ tabanı gösterilir.
- `og:image` SVG'dir; X/Twitter ve bazı platformlar SVG kartları göstermez. İstenirse
  `assets/og-cover.svg` → `assets/og-cover.png` (1200×630) olarak dışa aktarılıp
  meta etiketleri güncellenmelidir.

## Lisans / marka notu

Site içeriği Doruk OS projesine aittir. Ubuntu ve Canonical, Canonical Ltd.'nin tescilli
markalarıdır; Doruk OS bağımsız bir projedir ve Canonical tarafından onaylanmamıştır.
