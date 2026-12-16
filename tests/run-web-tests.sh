#!/usr/bin/env bash
# Doruk OS web — otomatik test koşucusu (D22 dev-web-tests)
# Kullanım: bash web/tests/run-web-tests.sh
# - Statik testler: test_static.py (JSON/şema/link/asset/a11y/wiki verisi)
# - Tarayıcı testleri: test_browser.py (Playwright + Chromium)
# - Yerel http.server rastgele boş portta başlatılır, bitince YALNIZCA PID ile kapatılır.
# - Loglar: out/test-runs/web-tests-<tarih>/
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$HERE/.." && pwd)"
ROOT="$(cd "$WEB/.." && pwd)"
TS="$(date +%Y%m%d-%H%M%S)"
OUT="$ROOT/out/test-runs/web-tests-$TS"
mkdir -p "$OUT"
echo "WEB=$WEB"
echo "OUT=$OUT"

# 1) Rastgele boş port (çakışma yok)
PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
if [ -z "$PORT" ]; then echo "HATA: boş port bulunamadı"; exit 2; fi
BASE_URL="http://127.0.0.1:$PORT/"
echo "PORT=$PORT BASE_URL=$BASE_URL"

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WEB" > "$OUT/server.log" 2>&1 &
SERVER_PID=$!
cleanup() {
  if [ -n "${SERVER_PID:-}" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
    echo "http.server kapatıldı (PID=$SERVER_PID)"
  fi
}
trap cleanup EXIT INT TERM

# Sunucu hazır olana kadar kısa bekleme döngüsü (timeout kontrollü)
READY=0
for i in $(seq 1 50); do
  if python3 -c "import urllib.request,sys; urllib.request.urlopen('$BASE_URL', timeout=1); sys.exit(0)" 2>/dev/null; then
    READY=1
    break
  fi
  sleep 0.1
done
if [ "$READY" != "1" ]; then
  echo "HATA: http.server hazır olmadı (PID=$SERVER_PID)"; cat "$OUT/server.log"; exit 2
fi

# 2) D21 / git durumu (kanıt)
{
  echo "## tarih: $(date -Iseconds)"
  echo "## web git HEAD:"; git -C "$WEB" log -1 --oneline 2>&1 || true
  echo "## web HEAD sha:"; git -C "$WEB" rev-parse HEAD 2>&1 || true
  echo "## web origin/main sha:"; git -C "$WEB" rev-parse origin/main 2>&1 || true
  echo "## web ahead/behind (origin/main...HEAD):"; git -C "$WEB" rev-list --left-right --count origin/main...HEAD 2>&1 || true
  echo "## web status --porcelain:"; git -C "$WEB" status --porcelain=v1 2>&1 || true
  echo "## manifest:"; python3 -c "import json;d=json.load(open('$WEB/data/download.json'));print(json.dumps({k:d.get(k) for k in ['version','file','size_bytes','sha256','release_tag']},ensure_ascii=False))" 2>&1 || true
  echo "## screenshots:"; ls -1 "$WEB/screenshots" 2>&1 || true
  echo "## gh release v2.1:"; timeout 12 gh release view v2.1 -R muhammetodosks/doruk-os-site --json tagName,isDraft,assets 2>&1 || true
  echo "## canli site HTTP:"; curl -sS -m 8 -o /dev/null -w 'HTTP %{http_code} %{url_effective}\n' https://muhammetodosks.github.io/doruk-os-site/ 2>&1 || true
  echo "## canli site indir.html HTTP:"; curl -sS -m 8 -o /dev/null -w 'HTTP %{http_code} %{url_effective}\n' https://muhammetodosks.github.io/doruk-os-site/indir.html 2>&1 || true
  echo "## canli GitHub commits/main sha:"; curl -sS -m 8 https://api.github.com/repos/muhammetodosks/doruk-os-site/commits/main 2>&1 | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('sha','?'))" 2>&1 || true
  echo "## canli data/download.json (özet):"; curl -sS -m 8 https://muhammetodosks.github.io/doruk-os-site/data/download.json 2>&1 | python3 -c $'import sys,json\nraw=sys.stdin.read()\ntry:\n d=json.loads(raw); print("version=%s tag=%s parts=%s" % (d.get("version"), d.get("release_tag"), len(d.get("parts",[]))))\nexcept Exception:\n print("JSON yok/gecersiz (canli site HTML/404 dondurdu)")' 2>&1 || true
} > "$OUT/d21-state.txt" 2>&1

# 3) Statik testler
echo "== STATIC =="
WEB_DIR="$WEB" timeout 300 python3 -u "$HERE/test_static.py" > "$OUT/static.log" 2>&1
RC_STATIC=$?
tail -12 "$OUT/static.log"

# 4) Tarayıcı testleri
echo "== BROWSER =="
WEB_DIR="$WEB" BASE_URL="$BASE_URL" timeout 300 python3 -u "$HERE/test_browser.py" > "$OUT/browser.log" 2>&1
RC_BROWSER=$?
tail -20 "$OUT/browser.log"

# 5) Özet + D21 push öncesi/sonrası (script çalışırken HEAD değişmiş olabilir)
{
  echo "web-tests-$TS"
  echo "static_rc=$RC_STATIC browser_rc=$RC_BROWSER"
  grep -E '^SUMMARY' "$OUT/static.log" || true
  grep -E '^SUMMARY' "$OUT/browser.log" || true
  echo "--- FAIL özeti ---"
  grep -h '^FAIL' "$OUT/static.log" "$OUT/browser.log" || true
  echo "--- D21 durum (koşu anı) ---"
  cat "$OUT/d21-state.txt"
} > "$OUT/summary.txt"
echo "== ÖZET =="
cat "$OUT/summary.txt"

# Sunucuyu PID ile kapat (trap da güvence)
cleanup
trap - EXIT INT TERM

if [ "$RC_STATIC" -eq 0 ] && [ "$RC_BROWSER" -eq 0 ]; then
  exit 0
else
  exit 1
fi
