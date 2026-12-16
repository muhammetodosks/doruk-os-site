Doruk OS — Parçalı indirme ve birleştirme (kısa kullanım)
=========================================================

Doruk OS 2.1 ISO'su (6.738.149.376 bayt, 6,74 GB) GitHub Releases üzerinde
4 parça hâlinde yayınlanır (her parça 1.684.537.344 bayt; GitHub'ın 2 GiB
dosya sınırının altında). Parçaları aynı klasöre indirip tek betikle
birleştirin; betik parçaları ve birleşik ISO'nun sha256 değerini doğrular.

İndirilecek dosyalar (hepsi aynı klasöre)
-----------------------------------------
  doruk-os-2.1-amd64.iso.part-01
  doruk-os-2.1-amd64.iso.part-02
  doruk-os-2.1-amd64.iso.part-03
  doruk-os-2.1-amd64.iso.part-04
  SHA256SUMS.txt       (parça ve ISO özetleri; gerçek sha256 değerleriyle)
  birlestir.sh         (Linux / macOS)
  birlestir.ps1        (Windows PowerShell)

Adres: https://github.com/muhammetodosks/doruk-os-site/releases/tag/v2.1
Tek doğruluk kaynağı: web/data/download.json

Linux / macOS
-------------
  cd /indirilenler
  bash birlestir.sh

Farklı klasör veya önek:
  bash birlestir.sh --dir /indirilenler
  bash birlestir.sh --prefix /veri/doruk-os-2.1-amd64.iso
  bash birlestir.sh --json /indirilenler/download.json
  bash birlestir.sh --help

Windows (PowerShell)
--------------------
  cd C:\indirilenler
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1

Seçenekler: -Dir, -Prefix, -Json, -Help
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 -Dir C:\indirilenler
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 -Help

Not: birlestir.ps1 UTF-8 (BOM'lu) kaydedilmiştir; eski PowerShell 5.1'de
Türkçe mesajlar için gerekirse önce `chcp 65001` çalıştırın.

Betik ne yapar?
---------------
  1. Parça listesini download.json'dan (yoksa 4 varsayılan parçadan) alır.
  2. Eksik parça ve hatalı bayt boyutunu kontrol eder.
  3. SHA256SUMS.txt varsa parça özetlerini `sha256sum -c` (Windows'ta
     Get-FileHash/certutil) ile doğrular; bozuk parçanın adını bildirir.
  4. Parçaları sırayla birleştirir (cat / akış kopyası).
  5. Birleşik ISO'nun bayt sayısını ve sha256 değerini doğrular.
  6. Hata olursa yarım/bozuk dosya bırakmaz, sıfır dışı çıkış kodu verir.
     Başarıda ISO'yu yerine taşır.

Beklenen tam ISO değerleri (2.1)
--------------------------------
  Dosya : doruk-os-2.1-amd64.iso
  Boyut : 6738149376 bayt (6,27 GiB / 6,74 GB)
  SHA256: 0b93181c69f77b6a07c7671fc48b927a5cec5c8cf41755b719f04aaaefe7123d

Bu değerler ve parça listesi tek doğruluk kaynağı web/data/download.json içinde
tutulur; yeni sürümde yalnızca o dosya güncellenir, betikler manifesti otomatik okur.

Disk alanı
----------
Parçalar (~6,74 GB) + birleşik ISO (~6,74 GB) için yaklaşık 13,5 GB boş
alan önerilir. Betik en az birleşik ISO boyutu kadar boş alan yoksa durur,
13,5 GB'ın altındaysa uyarı verir.

USB'ye yazma (uyarı)
--------------------
Yanlış hedef disk tüm verileri siler! Hedef diski mutlaka kontrol edin:
  Linux/macOS: sudo dd if=doruk-os-2.1-amd64.iso of=/dev/sdX bs=4M status=progress oflag=sync
  Windows    : Rufus (DD modu) veya Ventoy
Yazma yöntemleri ve doğrulama sihirbazı için web/indir.html sayfasına bakın.

Sorun giderme
-------------
  "parça boyutu hatalı" / "parça sha256 uyuşmuyor": adı geçen parçayı
  yeniden indirin. Tüm dosyaların aynı klasörde olduğundan emin olun.
  SHA256SUMS.txt yoksa parça doğrulaması atlanır; birleşik ISO yine de
  manifestteki sha256 ile doğrulanır.
