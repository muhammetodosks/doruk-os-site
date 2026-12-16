Bu klasör ekran görüntüleri içindir. Galeri bu dosyaları otomatik arar
(`assets/js/main.js` → `SHOTS`) ve **yalnızca var olanları** gösterir.

  Dosya               Başlık              Açıklama
  ------------------  ------------------  --------------------------------------------
  01-boot.png         Önyükleme menüsü    GRUB'da “Doruk OS 2.1 — Dene veya Kur” (2.1 ISO)
  02-gdm.png          Giriş ekranı        GDM, Doruk logosu, oturum/güç seçenekleri
  03-firstboot.png    İlk açılış          Doruk OS Karşılama: dil ve saat adımları
  04-desktop.png      Masaüstü            GNOME 46, stok Yaru, Doruk duvar kâğıdı yok
  05-magaza.png       Doruk Mağaza        Flathub + Snap, arama/kur/kaldır
  06-terminal.png     Terminal            doruk-durum / MEMFLOW / servis durumu
  07-doruk-info.png   Hakkında            Doruk OS 2.1, taban ve sistem bilgisi

Notlar
- 2.1 için 5 yeni kare (`01-boot`, `02-gdm`, `03-firstboot`, `06-terminal`,
  `07-doruk-info`) 1280×800 PNG olarak eklendi; galeri 7 kartı gösterir.
- Dosya yoksa o kart oluşturulmaz; kırık görsel veya “yakında” kartı kalmaz.
- Eski sürümden kalan `01-desktop.png`, `02-desktop.png`, `01-giris.png`,
  `02-masaustu.png` dosyaları galeride kullanılmaz (legacy yedek).
- Başlık/açıklama metinleri `assets/js/main.js` içindeki SHOTS dizisindedir;
  görsel içeriği değişirse o metinleri güncelleyin. Lightbox bu metinleri ve
  klavye gezinmesini kullanır.
- Önerilen boyut 1280×800 veya 1600×1000 (16:10), PNG.
