Bu klasör ekran görüntüleri içindir. Galeri bu dosyaları otomatik arar
(`assets/js/main.js` → SHOTS) ve **yalnızca var olanları** gösterir.

  Dosya               Başlık              Açıklama
  ------------------  ------------------  --------------------------------------------
  01-boot.png         Önyükleme menüsü    GRUB'da Doruk OS 2.0 — Dene veya Kur
  02-gdm.png          Giriş ekranı        GDM, Doruk logosu, oturum/güç seçenekleri
  03-firstboot.png    İlk açılış          Doruk OS Karşılama: dil ve saat adımları
  04-desktop.png      Masaüstü            GNOME 46, stok Yaru, Doruk duvar kâğıdı yok
  05-magaza.png       Doruk Mağaza        Flathub + Snap, arama/kur/kaldır
  06-terminal.png     Terminal            dorukd / memflowd / doruk-powerd durumu
  07-doruk-info.png   Hakkında            Sürüm, taban ve sistem bilgisi

Notlar
- Dosya yoksa o kart oluşturulmaz; kırık görsel veya “yakında” kartı kalmaz.
  7 dosyanın hepsi gelince galeri 3+3+1 düzenine geçer (son kart tam genişlik).
- Mevcut eski dosyalar (`01-desktop.png`, `02-desktop.png`, `01-giris.png`,
  `02-masaustu.png`) yeni isimlerle çakışmaz. `01-desktop.png` sadece
  `03-firstboot.png` gelene kadar “İlk açılış” için yedek olarak kullanılır.
  Yeni kareler geldikten sonra eski dosyalar silinebilir.
- Önerilen boyut 1280×800 veya 1600×1000 (16:10), PNG.
- Başlık/açıklama metinleri `main.js` içindeki SHOTS dizisindedir; görsel içeriği
  değişirse o metinleri güncelleyin. Lightbox bu metinleri ve klavye gezinmesini kullanır.
