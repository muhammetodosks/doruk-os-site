#!/usr/bin/env bash
# Doruk OS — parçalı ISO birleştirme ve doğrulama betiği (Linux / macOS)
# Parçaları sırayla birleştirir, SHA256SUMS.txt varsa parçaları doğrular,
# birleşik ISO'nun bayt sayısını ve sha256 değerini doğrular.
# Hata durumunda yarım/bozuk çıktı bırakmaz ve sıfır dışı çıkış kodu verir.

set -u
set -o pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

# Yedek (manifest bulunamazsa) gerçek 2.0 ISO değerleri
DEFAULT_FILE="doruk-os-2.0-amd64.iso"
DEFAULT_SHA="54bd226ebf9be34a8bb78bdf4668eaefccfa71c586eb51a6da7c8d1bb39701b4"
DEFAULT_SIZE="6738149376"

JSON_FILE=""
DIR_ARG=""
PREFIX_ARG=""
POSITIONAL=""

say() { printf '%s\n' "$*"; }
err() { printf 'HATA: %s\n' "$*" >&2; }

usage() {
  cat <<'EOF'
Doruk OS parçalı ISO birleştirme betiği (Linux / macOS)

KULLANIM
  bash birlestir.sh [SEÇENEKLER] [DIZIN | ONEK]

SEÇENEKLER
  -C, --dir DIZIN      Parçaların bulunduğu ve ISO'nun yazılacağı dizin
  -p, --prefix ONEK    Parça/çıktı öneki (örn. /veri/doruk-os-2.0-amd64.iso)
                       Parçalar ONEK.part-01 ... ve çıktı ONEK olur.
  -j, --json DOSYA     download.json / release.json manifesti
                       (varsayılan: betiğin yanındaki download.json,
                        release.json veya ../data/download.json)
  -h, --help           Bu yardımı göster

ARGÜMAN
  DIZIN                Parçaların bulunduğu klasör (varsayılan: betiğin klasörü)
  ONEK                 Dizin yerine tam önek yolu da verilebilir

YAPILANLAR
  1. Parça listesini manifestten (yoksa 4 varsayılan parçadan) alır.
  2. Her parçanın varlığını ve bayt boyutunu kontrol eder.
  3. SHA256SUMS.txt varsa parça özetlerini sha256sum -c ile doğrular.
  4. Parçaları sırayla cat ile birleştirir (geçici dosyaya yazar).
  5. Birleşik ISO'nun bayt sayısını ve sha256 değerini doğrular.
  6. Başarılıysa ISO'yu yerine taşır; hata olursa geçici dosyayı siler.

ÇIKIŞ KODLARI
  0  Başarılı (ISO oluşturuldu ve doğrulandı)
  1  Doğrulama / birleştirme / dosya hatası
  2  Kullanım hatası

NOT
  Disk alanı: parçalar (~6,74 GB) + birleşik ISO (~6,74 GB) için
  yaklaşık 13,5 GB boş alan önerilir; en az birleşik ISO boyutu kadar
  boş alan zorunludur.

ÖRNEK
  bash birlestir.sh
  bash birlestir.sh /indirilenler
  bash birlestir.sh --dir /indirilenler --json download.json
  bash birlestir.sh --prefix /veri/doruk-os-2.0-amd64.iso

Windows için: powershell -ExecutionPolicy Bypass -File birlestir.ps1
EOF
}

# ---------- argüman ayrıştırma ----------
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    -C|--dir)
      [ $# -ge 2 ] || { err "--dir için bir dizin gerekli"; exit 2; }
      DIR_ARG="$2"; shift 2
      ;;
    --dir=*)
      DIR_ARG="${1#*=}"; shift
      ;;
    -p|--prefix)
      [ $# -ge 2 ] || { err "--prefix için bir önek gerekli"; exit 2; }
      PREFIX_ARG="$2"; shift 2
      ;;
    --prefix=*)
      PREFIX_ARG="${1#*=}"; shift
      ;;
    -j|--json)
      [ $# -ge 2 ] || { err "--json için bir dosya gerekli"; exit 2; }
      JSON_FILE="$2"; shift 2
      ;;
    --json=*)
      JSON_FILE="${1#*=}"; shift
      ;;
    --)
      shift
      [ $# -le 1 ] || { err "fazla argüman"; exit 2; }
      [ $# -eq 1 ] && POSITIONAL="$1"
      shift $#
      ;;
    -*)
      err "bilinmeyen seçenek: $1 (yardım için --help)"
      exit 2
      ;;
    *)
      if [ -n "$POSITIONAL" ]; then
        err "fazla argüman: $1 (yardım için --help)"
        exit 2
      fi
      POSITIONAL="$1"
      shift
      ;;
  esac
done

if [ -n "$POSITIONAL" ]; then
  if [ -n "$DIR_ARG" ] || [ -n "$PREFIX_ARG" ]; then
    err "konumsal argüman --dir/--prefix ile birlikte kullanılamaz"
    exit 2
  fi
  if [ -d "$POSITIONAL" ]; then
    DIR_ARG="$POSITIONAL"
  else
    PREFIX_ARG="$POSITIONAL"
  fi
fi

if [ -n "$DIR_ARG" ] && [ -n "$PREFIX_ARG" ]; then
  err "--dir ve --prefix birlikte kullanılamaz"
  exit 2
fi

# ---------- yardımcılar ----------
hash_file() {
  local f="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -- "$f" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -- "$f" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$f" | awk '{print $NF}'
  else
    err "sha256 aracı bulunamadı (sha256sum, shasum veya openssl gerekli)"
    return 1
  fi
}

file_size() {
  local f="$1"
  if stat -c%s -- "$f" >/dev/null 2>&1; then
    stat -c%s -- "$f"
  else
    stat -f%z -- "$f"
  fi
}

# JSON'u düz satırlara çevirir: KEY<TAB>DEGER
# python3 varsa kullanır, yoksa jq, o da yoksa basit awk ayrıştırıcı.
parse_manifest() {
  local jf="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$jf" <<'PYEOF'
import json, sys
try:
    with open(sys.argv[1], "r", encoding="utf-8") as fh:
        d = json.load(fh)
except Exception as exc:
    print("PARSE_ERROR\t%s" % exc)
    sys.exit(0)
def emit(key, val):
    print("%s\t%s" % (key, "" if val is None else val))
emit("VERSION", d.get("version"))
emit("FILE", d.get("file"))
emit("SIZE", d.get("size_bytes"))
emit("SHA", d.get("sha256"))
emit("RELEASE_TAG", d.get("release_tag"))
for p in (d.get("parts") or []):
    print("PART\t%s\t%s\t%s" % (
        p.get("name", ""),
        p.get("bytes", ""),
        "" if p.get("sha256") is None else p.get("sha256", ""),
    ))
PYEOF
  elif command -v jq >/dev/null 2>&1; then
    jq -r '
      "VERSION\t" + (.version // ""),
      "FILE\t" + (.file // ""),
      "SIZE\t" + ((.size_bytes // 0) | tostring),
      "SHA\t" + (.sha256 // ""),
      "RELEASE_TAG\t" + (.release_tag // "")
    ' "$jf" 2>/dev/null || { printf 'PARSE_ERROR\tjq\n'; return 0; }
    jq -r '.parts[]? | "PART\t" + (.name // "") + "\t" + ((.bytes // 0) | tostring) + "\t" + (.sha256 // "")' "$jf" 2>/dev/null
  else
    # Basit, girintili JSON için yeterli awk ayrıştırıcı
    awk '
      function val(s) {
        sub(/^[^:]*:[[:space:]]*/, "", s)
        sub(/,[[:space:]]*$/, "", s)
        gsub(/^[[:space:]]+|[[:space:]]+$/, "", s)
        gsub(/^"|"$/, "", s)
        return s
      }
      /"version"[[:space:]]*:/ { print "VERSION\t" val($0) }
      /"file"[[:space:]]*:/ { print "FILE\t" val($0) }
      /"size_bytes"[[:space:]]*:/ { print "SIZE\t" val($0) }
      /"sha256"[[:space:]]*:/ && !inparts { print "SHA\t" val($0) }
      /"release_tag"[[:space:]]*:/ { print "RELEASE_TAG\t" val($0) }
      /"parts"[[:space:]]*:/ { inparts = 1 }
      inparts && /\{/ { name = ""; bytes = ""; sha = "" }
      inparts && /"name"[[:space:]]*:/ { name = val($0) }
      inparts && /"bytes"[[:space:]]*:/ { bytes = val($0) }
      inparts && /"sha256"[[:space:]]*:/ { sha = val($0); if (sha == "null") sha = "" }
      inparts && /\}/ {
        if (name != "") print "PART\t" name "\t" bytes "\t" sha
        name = ""; bytes = ""; sha = ""
      }
      inparts && /\]/ { inparts = 0 }
    ' "$jf"
  fi
}

# ---------- manifest yükleme ----------
if [ -n "$JSON_FILE" ]; then
  if [ ! -f "$JSON_FILE" ]; then
    err "manifest bulunamadı: $JSON_FILE"
    exit 1
  fi
else
  for cand in \
    "$SCRIPT_DIR/download.json" \
    "$SCRIPT_DIR/release.json" \
    "$SCRIPT_DIR/../data/download.json" \
    "$PWD/download.json"; do
    if [ -f "$cand" ]; then
      JSON_FILE="$cand"
      break
    fi
  done
fi

VERSION=""
FILE="$DEFAULT_FILE"
EXPECTED_SHA="$DEFAULT_SHA"
SIZE_BYTES="$DEFAULT_SIZE"
RELEASE_TAG=""
PART_NAMES=()
PART_BYTES=()
PART_SHAS=()

if [ -n "$JSON_FILE" ]; then
  say "Manifest: $JSON_FILE"
  while IFS=$'\t' read -r key a b c; do
    case "$key" in
      VERSION) VERSION="$a" ;;
      FILE) [ -n "$a" ] && FILE="$a" ;;
      SIZE) [ -n "$a" ] && SIZE_BYTES="$a" ;;
      SHA) [ -n "$a" ] && EXPECTED_SHA="$a" ;;
      RELEASE_TAG) RELEASE_TAG="$a" ;;
      PART)
        [ -n "$a" ] || continue
        PART_NAMES+=("$a")
        PART_BYTES+=("${b:-}")
        PART_SHAS+=("${c:-}")
        ;;
      PARSE_ERROR)
        err "manifest okunamadı: $JSON_FILE ($a)"
        exit 1
        ;;
    esac
  done < <(parse_manifest "$JSON_FILE")
else
  say "Manifest bulunamadı; yerleşik 2.0 değerleri kullanılıyor."
fi

case "$SIZE_BYTES" in
  ''|*[!0-9]*)
    err "geçersiz size_bytes değeri: $SIZE_BYTES"
    exit 1
    ;;
esac

if [ -z "$EXPECTED_SHA" ] || ! printf '%s' "$EXPECTED_SHA" | grep -Eq '^[0-9a-fA-F]{64}$'; then
  err "geçersiz beklenen sha256 değeri: $EXPECTED_SHA"
  exit 1
fi
EXPECTED_SHA="$(printf '%s' "$EXPECTED_SHA" | tr 'A-F' 'a-f')"

# Manifestte parça listesi yoksa 4 eşit parçaya böl (2.0 ile uyumlu)
if [ "${#PART_NAMES[@]}" -eq 0 ]; then
  n=4
  base=$(( SIZE_BYTES / n ))
  rem=$(( SIZE_BYTES - base * n ))
  for i in 1 2 3 4; do
    PART_NAMES+=("$(printf '%s.part-%02d' "$FILE" "$i")")
    if [ "$i" -eq "$n" ]; then
      PART_BYTES+=("$(( base + rem ))")
    else
      PART_BYTES+=("$base")
    fi
    PART_SHAS+=("")
  done
fi

# Parça baytları toplamı ISO boyutuna eşit mi? (boyut boşsa eşit dağıt)
sum_parts=0
for i in "${!PART_NAMES[@]}"; do
  pb="${PART_BYTES[$i]:-}"
  if [ -z "$pb" ]; then
    n="${#PART_NAMES[@]}"
    base=$(( SIZE_BYTES / n ))
    rem=$(( SIZE_BYTES - base * n ))
    if [ "$i" -eq $(( n - 1 )) ]; then pb=$(( base + rem )); else pb="$base"; fi
    PART_BYTES[$i]="$pb"
  fi
  case "$pb" in
    ''|*[!0-9]*) err "geçersiz parça bayt değeri: ${PART_NAMES[$i]}"; exit 1 ;;
  esac
  sum_parts=$(( sum_parts + pb ))
done
if [ "$sum_parts" -ne "$SIZE_BYTES" ]; then
  err "manifest tutarsız: parça baytları toplamı ($sum_parts) != size_bytes ($SIZE_BYTES)"
  exit 1
fi

# ---------- konumlandırma ----------
if [ -n "$PREFIX_ARG" ]; then
  OUTPUT="$PREFIX_ARG"
  OUT_DIR="$(dirname -- "$OUTPUT")"
  PARTS_DIR="$OUT_DIR"
else
  if [ -n "$DIR_ARG" ]; then
    OUT_DIR="$DIR_ARG"
  else
    OUT_DIR="$SCRIPT_DIR"
  fi
  OUTPUT="$OUT_DIR/$FILE"
  PARTS_DIR="$OUT_DIR"
fi

if [ ! -d "$OUT_DIR" ]; then
  err "dizin bulunamadı: $OUT_DIR"
  exit 1
fi

LOCAL_PARTS=()
for i in "${!PART_NAMES[@]}"; do
  name="${PART_NAMES[$i]}"
  if [ -n "$PREFIX_ARG" ]; then
    if [ "${name#"$FILE"}" != "$name" ]; then
      suffix="${name#"$FILE"}"
      local_part="${PREFIX_ARG}${suffix}"
    else
      local_part="$OUT_DIR/$(basename -- "$name")"
    fi
  else
    local_part="$OUT_DIR/$(basename -- "$name")"
  fi
  LOCAL_PARTS+=("$local_part")
done

# ---------- disk alanı ----------
avail_kb=$(df -Pk "$OUT_DIR" 2>/dev/null | awk 'NR==2 {print $4}')
if [ -n "$avail_kb" ]; then
  avail_bytes=$(( avail_kb * 1024 ))
  need_min=$(( SIZE_BYTES + 1048576 ))
  if [ "$avail_bytes" -lt "$need_min" ]; then
    err "yetersiz disk alanı: boş $(( avail_bytes / 1048576 )) MiB, gerekli en az $(( need_min / 1048576 )) MiB"
    err "parçaları ve çıktıyı barındıracak daha geniş bir diske kopyalayıp tekrar deneyin."
    exit 1
  fi
  if [ "$avail_bytes" -lt $(( SIZE_BYTES * 2 )) ]; then
    say "UYARI: disk alanı $(( avail_bytes / 1048576 )) MiB; parçalar + birleşik ISO için ~$(( (SIZE_BYTES * 2) / 1048576 )) MiB (yaklaşık 13,5 GB) önerilir."
  fi
fi

# ---------- parça kontrolleri ----------
say "Sürüm: ${VERSION:-bilinmiyor}  Dosya: $FILE"
say "Beklenen boyut: $SIZE_BYTES bayt"
say "Beklenen sha256: $EXPECTED_SHA"

for i in "${!LOCAL_PARTS[@]}"; do
  p="${LOCAL_PARTS[$i]}"
  pname="${PART_NAMES[$i]}"
  pb="${PART_BYTES[$i]}"
  if [ ! -f "$p" ]; then
    err "eksik parça: $(basename -- "$p") (beklenen ad: $pname)"
    exit 1
  fi
  actual_size=$(file_size "$p")
  if [ "$actual_size" -ne "$pb" ]; then
    err "parça boyutu hatalı: $(basename -- "$p") — beklenen $pb bayt, bulunan $actual_size bayt"
    err "Bu parçayı yeniden indirin: $pname"
    exit 1
  fi
done
say "Parça boyutları tamam (${#LOCAL_PARTS[@]} parça)."

# ---------- SHA256SUMS.txt parça doğrulaması ----------
SUMS_FILE=""
for cand in "$PARTS_DIR/SHA256SUMS.txt" "$PARTS_DIR/SHA256SUMS" "$SCRIPT_DIR/SHA256SUMS.txt"; do
  if [ -f "$cand" ]; then
    SUMS_FILE="$cand"
    break
  fi
done

VERIFIED_VIA_SUMS=0
if [ -n "$SUMS_FILE" ]; then
  # Sadece bizim parçalara ait geçerli satırları süz (CRef satır sonu ve yorumları at)
  TMP_SUMS="$(mktemp "${TMPDIR:-/tmp}/doruk-sums.XXXXXX")" || { err "geçici dosya oluşturulamadı"; exit 1; }
  > "$TMP_SUMS"
  for i in "${!LOCAL_PARTS[@]}"; do
    b="$(basename -- "${LOCAL_PARTS[$i]}")"
    line="$(tr -d '\r' < "$SUMS_FILE" | awk -v n="$b" '
      /^[[:space:]]*#/ { next }
      NF >= 2 {
        f = $2
        sub(/^\*/, "", f)
        sub(/^\.\//, "", f)
        gsub(/^[[:space:]]+|[[:space:]]+$/, "", f)
        if (f == n && $1 ~ /^[0-9a-fA-F]{64}$/) { print tolower($1) "  " n; found=1 }
      }
      END { if (!found) exit 1 }
    ')"
    if [ $? -eq 0 ] && [ -n "$line" ]; then
      printf '%s\n' "$line" >> "$TMP_SUMS"
    fi
  done

  entry_count=$(grep -c . "$TMP_SUMS" 2>/dev/null || true)
  if [ "${entry_count:-0}" -eq 0 ]; then
    say "Bilgi: $(basename -- "$SUMS_FILE") içinde parça özeti yok; parça sha256 doğrulaması atlandı."
    rm -f -- "$TMP_SUMS"
  else
    if [ "$entry_count" -ne "${#LOCAL_PARTS[@]}" ]; then
      rm -f -- "$TMP_SUMS"
      err "$(basename -- "$SUMS_FILE") içinde tüm parçalar için özet yok ($entry_count/${#LOCAL_PARTS[@]}); dosya eksik veya bozuk."
      exit 1
    fi
    say "Parça sha256 doğrulaması: $(basename -- "$SUMS_FILE")"
    if command -v sha256sum >/dev/null 2>&1; then
      if ! ( cd -- "$PARTS_DIR" && sha256sum -c "$TMP_SUMS" ); then
        rm -f -- "$TMP_SUMS"
        err "parça sha256 doğrulaması başarısız — yukarıdaki FAILED parçayı yeniden indirin."
        exit 1
      fi
    else
      # macOS gibi sha256sum olmayan ortamlar için eşdeğer doğrulama
      while IFS= read -r l; do
        exp="${l%%  *}"; fn="${l#*  }"
        got="$(hash_file "$PARTS_DIR/$fn")" || { rm -f -- "$TMP_SUMS"; exit 1; }
        if [ "$got" != "$exp" ]; then
          rm -f -- "$TMP_SUMS"
          err "parça sha256 uyuşmuyor: $fn (beklenen $exp, hesaplanan $got)"
          exit 1
        fi
        say "$fn: OK"
      done < "$TMP_SUMS"
    fi
    rm -f -- "$TMP_SUMS"
    VERIFIED_VIA_SUMS=1
  fi
else
  say "Bilgi: SHA256SUMS.txt bulunamadı; parça sha256 doğrulaması manifest/çıktı üzerinden yapılacak."
fi

# Manifestte parça sha256 değerleri doluysa ve SUMS ile doğrulanmadıysa doğrula
if [ "$VERIFIED_VIA_SUMS" -eq 0 ]; then
  for i in "${!LOCAL_PARTS[@]}"; do
    ps="${PART_SHAS[$i]:-}"
    if [ -n "$ps" ]; then
      got="$(hash_file "${LOCAL_PARTS[$i]}")" || exit 1
      if [ "$got" != "$(printf '%s' "$ps" | tr 'A-F' 'a-f')" ]; then
        err "parça sha256 uyuşmuyor: $(basename -- "${LOCAL_PARTS[$i]}")"
        err "beklenen: $ps"
        err "hesaplanan: $got"
        exit 1
      fi
      say "Parça sha256 OK (manifest): $(basename -- "${LOCAL_PARTS[$i]}")"
    fi
  done
fi

# ---------- birleştirme ----------
TMP_OUT=""
cleanup() {
  if [ -n "$TMP_OUT" ] && [ -f "$TMP_OUT" ]; then
    rm -f -- "$TMP_OUT"
  fi
}
trap cleanup EXIT INT TERM

TMP_OUT="${OUTPUT}.tmp.$$"
rm -f -- "$TMP_OUT"
say "Parçalar birleştiriliyor -> $(basename -- "$OUTPUT")"
if ! cat -- "${LOCAL_PARTS[@]}" > "$TMP_OUT"; then
  err "birleştirme sırasında yazma hatası (disk dolu veya izin sorunu olabilir)."
  exit 1
fi

merged_size=$(file_size "$TMP_OUT")
if [ "$merged_size" -ne "$SIZE_BYTES" ]; then
  err "birleşik dosya boyutu hatalı: beklenen $SIZE_BYTES bayt, oluşan $merged_size bayt"
  exit 1
fi

say "Birleşik ISO sha256 hesaplanıyor..."
actual_sha="$(hash_file "$TMP_OUT")" || exit 1
actual_sha="$(printf '%s' "$actual_sha" | tr 'A-F' 'a-f')"
if [ "$actual_sha" != "$EXPECTED_SHA" ]; then
  err "birleşik ISO sha256 uyuşmuyor!"
  err "beklenen:  $EXPECTED_SHA"
  err "hesaplanan: $actual_sha"
  err "Geçici dosya silindi; bozuk veya eksik ISO bırakılmadı."
  exit 1
fi

if ! mv -f -- "$TMP_OUT" "$OUTPUT"; then
  err "doğrulanan ISO yerine taşınamadı: $OUTPUT"
  exit 1
fi
TMP_OUT=""

say "TAMAM: $(basename -- "$OUTPUT") oluşturuldu ve doğrulandı."
say "  Boyut : $merged_size bayt"
say "  SHA256: $actual_sha"
say "ISO hazır. USB'ye yazmadan önce hedef diski kontrol edin:"
say "  sudo dd if=\"$OUTPUT\" of=/dev/sdX bs=4M status=progress oflag=sync"
exit 0
