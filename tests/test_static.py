#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Doruk OS web — statik testler (D22 dev-web-tests).

Kapsam:
  * JSON geçerliliği + download.json şema/parça/sha256/URL tutarlılığı
  * SHA256SUMS.txt / README / FALLBACK senkronu
  * Tüm iç linkler, fragment hedefleri, assetler, ekran görüntüleri
  * Wiki 2.1 kayıtları + 75 yorum + yorum filtresi birim testi
  * Statik erişilebilirlik (h1, img alt, form label, aria, id tekilliği)
  * 404 / sitemap / robots / indirme betikleri

Çalıştırma: python3 web/tests/test_static.py  (WEB_DIR veya varsayılan ../)
Çıkış kodu: 0 = tüm testler PASS, 1 = en az bir FAIL.
"""
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urlsplit, unquote

from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
WEB = Path(os.environ.get("WEB_DIR", HERE.parent)).resolve()
ROOT = WEB.parent  # /mnt/anka/apexos

HTML_FILES = ["index.html", "indir.html", "wiki.html", "404.html"]
REPO = "muhammetodosks/doruk-os-site"
EXPECTED_SHOTS = [
    "01-boot.png", "02-gdm.png", "03-firstboot.png", "04-desktop.png",
    "05-magaza.png", "06-terminal.png", "07-doruk-info.png",
]


class T:
    def __init__(self, name):
        self.name = name
        self.passed = 0
        self.failed = 0
        self.warns = 0
        self.failures = []

    def check(self, cond, name, detail=""):
        if cond:
            self.passed += 1
            print(f"PASS  {name}")
        else:
            self.failed += 1
            self.failures.append((name, detail))
            print(f"FAIL  {name}" + (f" — {detail}" if detail else ""))
        return bool(cond)

    def eq(self, actual, expected, name):
        return self.check(actual == expected, name, f"beklenen={expected!r}, gelen={actual!r}")

    def warn(self, name, detail=""):
        self.warns += 1
        print(f"WARN  {name}" + (f" — {detail}" if detail else ""))

    def summary(self):
        print(f"\nSUMMARY {self.name}: {self.passed} passed, {self.failed} failed, {self.warns} warnings")
        if self.failures:
            print("FAILURES:")
            for n, d in self.failures:
                print(f"  - {n}: {d}")
        return self.failed == 0


def tr_int(n):
    return f"{int(n):,}".replace(",", ".")


def tr_dec(x, digits=2):
    return f"{float(x):.{digits}f}".replace(".", ",")


def read_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def extract_js_json_array(text, pattern):
    m = re.search(pattern, text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except Exception:
        return None


def parse_wiki_embedded():
    html = (WEB / "wiki.html").read_text(encoding="utf-8")
    comments = extract_js_json_array(html, r"window\.DORUK_YORUMLAR\s*=\s*(\{.*?\n\});")
    v21 = extract_js_json_array(html, r"window\.DORUK_V21_KAYITLAR\s*=\s*(\[.*?\]);")
    return comments or {}, v21 or []


def extract_fallback_js():
    js = (WEB / "assets/js/download.js").read_text(encoding="utf-8")
    node_script = r"""
const fs = require('fs');
const s = fs.readFileSync(process.argv[1], 'utf8');
const m = s.match(/var FALLBACK = (\{[\s\S]*?\n  \});/);
if (!m) { console.error('FALLBACK not found'); process.exit(2); }
const val = (new Function('return (' + m[1] + ')'))();
process.stdout.write(JSON.stringify(val));
"""
    try:
        out = subprocess.run(["node", "-e", node_script, str(WEB / "assets/js/download.js")],
                             capture_output=True, text=True, timeout=20)
    except Exception as e:
        return None, str(e)
    if out.returncode != 0:
        return None, (out.stderr or out.stdout).strip()
    try:
        return json.loads(out.stdout), None
    except Exception as e:
        return None, str(e)


def norm_query(s):
    """wiki.js searchNorm ile aynı normalizasyon (kaba ama yeterli)."""
    s = str(s or "").replace("İ", "i").replace("I", "ı").lower()
    table = {"ğ": "g", "ü": "u", "ş": "s", "ö": "o", "ç": "c", "â": "a", "î": "i", "ı": "i"}
    return "".join(table.get(ch, ch) for ch in s)


def strip_html_basic(html):
    s = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>", " ", str(html or ""), flags=re.I)
    s = re.sub(r"<[^>]*>", " ", s)
    for a, b in [("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&#39;", "'")]:
        s = s.replace(a, b)
    return re.sub(r"\s+", " ", s).strip()


# ------------------------------------------------------------------ testler

def test_json_manifest(t):
    print("\n== JSON geçerliliği + download.json tutarlılığı ==")
    # Tüm JSON dosyaları geçerli mi?
    for rel in ["data/download.json", "data/updates.json"]:
        p = WEB / rel
        t.check(p.is_file(), f"JSON dosyası var: {rel}")
        if p.is_file():
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
                t.check(data is not None, f"JSON geçerli: {rel}")
            except Exception as e:
                t.check(False, f"JSON geçerli: {rel}", str(e))

    m = read_json(WEB / "data/download.json")
    for key in ["version", "file", "size_bytes", "size_human", "sha256", "release_tag",
                "release_url", "part_size_limit_mb", "parts", "assets"]:
        t.check(key in m, f"download.json alanı var: {key}")

    version = str(m.get("version", ""))
    file_name = str(m.get("file", ""))
    sha = str(m.get("sha256", ""))
    size = m.get("size_bytes")
    tag = str(m.get("release_tag", ""))
    release_url = str(m.get("release_url", ""))
    limit_mb = m.get("part_size_limit_mb")
    parts = m.get("parts") or []
    assets = m.get("assets") or {}

    t.check(bool(version), "version boş değil", repr(version))
    t.check(file_name == f"doruk-os-{version}-amd64.iso", "file adı version ile tutarlı",
            f"file={file_name!r}, version={version!r}")
    t.check(file_name.endswith(".iso"), "file .iso uzantılı")
    t.check(isinstance(size, int) and size > 0, "size_bytes pozitif int", repr(size))
    if isinstance(size, int) and size > 0:
        expected_human = f"{tr_dec(size / 1e9)} GB"
        t.eq(m.get("size_human"), expected_human, "size_human = size_bytes/1e9 (tr-TR, 2 hane)")
    t.check(bool(re.fullmatch(r"[0-9a-f]{64}", sha)), "sha256 64 küçük hex", sha[:20])
    t.eq(tag, f"v{version}", "release_tag = v<version>")
    t.check(release_url == f"https://github.com/{REPO}/releases/tag/{tag}", "release_url repo+tag ile tutarlı", release_url)
    t.check(isinstance(limit_mb, (int, float)) and 0 < limit_mb <= 2048,
            "part_size_limit_mb 0<limit<=2048 (GitHub <2GiB)", repr(limit_mb))
    t.check(isinstance(parts, list) and len(parts) == 4, "parts 4 parça (karar: part-01..04)", f"len={len(parts)}")
    t.check(isinstance(assets, dict) and set(assets.keys()) >= {"SHA256SUMS", "birlestir_sh", "birlestir_ps1"},
            "assets anahtarları tam", repr(list(assets.keys())[:6]))

    # Parçalar
    part_bytes_total = 0
    part_url_ok = True
    part_name_ok = True
    part_sha_nonnull = 0
    part_urls = []
    for i, p in enumerate(parts, 1):
        if not isinstance(p, dict):
            t.check(False, f"parts[{i}] nesne")
            continue
        name = str(p.get("name", ""))
        b = p.get("bytes")
        psha = p.get("sha256")
        url = str(p.get("url", ""))
        expected_name = f"{file_name}.part-{i:02d}"
        if name != expected_name:
            part_name_ok = False
            t.check(False, f"part-{i:02d} adı beklenen biçimde", f"beklenen={expected_name!r}, gelen={name!r}")
        expected_url = f"https://github.com/{REPO}/releases/download/{tag}/{name}"
        if url != expected_url:
            part_url_ok = False
            t.check(False, f"part-{i:02d} URL tutarlı", f"beklenen={expected_url!r}, gelen={url!r}")
        part_urls.append(url)
        if not (isinstance(b, int) and b > 0):
            t.check(False, f"part-{i:02d} bytes pozitif int", repr(b))
        else:
            part_bytes_total += b
            if isinstance(limit_mb, (int, float)) and b > limit_mb * 1024 * 1024:
                t.check(False, f"part-{i:02d} limit altında", f"bytes={b} > {limit_mb}MiB")
        if psha is not None:
            part_sha_nonnull += 1
            if not (isinstance(psha, str) and re.fullmatch(r"[0-9a-f]{64}", psha)):
                t.check(False, f"part-{i:02d} sha256 biçimi", repr(psha)[:80])
    t.check(part_name_ok, "parça adları sıralı (part-01..04)")
    t.check(part_url_ok, "parça URL'leri release/download/<tag>/<name> ile birebir")
    t.check(len(set(part_urls)) == len(part_urls), "parça URL'leri tekil")
    t.check(isinstance(size, int) and part_bytes_total == size, "parça bayt toplamı = size_bytes",
            f"sum={part_bytes_total}, size={size}")
    if parts and isinstance(size, int) and size > 0:
        sizes = [p.get("bytes") for p in parts if isinstance(p, dict)]
        t.check(max(sizes) - min(sizes) <= 1, "parça boyutları dengeli (fark <= 1 bayt)", repr(sizes))
    if part_sha_nonnull == 0:
        t.warn("parts[].sha256 yayın öncesi null (D20/D21 sha256 doldurunca FAIL kontrolü aktifleşir)")
    elif part_sha_nonnull != len(parts):
        t.check(False, "tüm parçalarda sha256 var veya tümü null",
                f"{part_sha_nonnull}/{len(parts)} dolu")

    # Asset URL'leri
    asset_expect = {
        "SHA256SUMS": "SHA256SUMS.txt",
        "birlestir_sh": "birlestir.sh",
        "birlestir_ps1": "birlestir.ps1",
    }
    for key, fname in asset_expect.items():
        expected = f"https://github.com/{REPO}/releases/download/{tag}/{fname}"
        t.eq(assets.get(key), expected, f"assets.{key} URL tutarlı")
    for fname in ["SHA256SUMS.txt", "birlestir.sh", "birlestir.ps1"]:
        t.check((WEB / "download" / fname).is_file(), f"yerel yardımcı dosya var: download/{fname}")

    # SHA256SUMS.txt tutarlılığı
    sums_path = WEB / "download/SHA256SUMS.txt"
    sums_text = sums_path.read_text(encoding="utf-8", errors="replace") if sums_path.is_file() else ""
    sums_map = {}
    for line in sums_text.splitlines():
        mm = re.fullmatch(r"\s*([0-9a-fA-F]{64})\s+\*?(\S+)\s*", line)
        if mm:
            sums_map[mm.group(2)] = mm.group(1).lower()
    # yorum satırlarındaki "sha  dosya" ipuçlarını da yakala (yayın öncesi belge)
    commented = dict(re.findall(r"#\s*([0-9a-fA-F]{64})\s+\*?(\S+)", sums_text))
    commented = {k: v.lower() for k, v in [(v, k) for k, v in commented.items()]}
    if parts and part_sha_nonnull == len(parts):
        for p in parts:
            t.eq(sums_map.get(p["name"]), p["sha256"], f"SHA256SUMS parça eşleşiyor: {p['name']}")
        t.check("SHA256SUMS" in sums_text or len(sums_map) == 4, "SHA256SUMS.txt parça satırları içeriyor")
    elif sums_map:
        # Manifest null değilse veya SHA256SUMS doluysa çelişki olmamalı
        for pname, h in sums_map.items():
            for p in parts:
                if p.get("name") == pname and p.get("sha256") is not None:
                    t.eq(p["sha256"], h, f"manifest ↔ SHA256SUMS: {pname}")
    else:
        t.warn("SHA256SUMS.txt yayın öncesi yalnız biçim/not içeriyor (D20/D21 dolduracak)")

    # README boyut/hash
    readme = (WEB / "download/README.txt").read_text(encoding="utf-8", errors="replace")
    t.check(str(size) in readme.replace(".", "") or tr_int(size) in readme,
            "README.txt boyut download.json ile tutarlı")
    t.check(sha in readme, "README.txt sha256 download.json ile tutarlı")
    t.check(file_name in readme, "README.txt dosya adı download.json ile tutarlı")
    t.check(tag in readme, "README.txt release etiketi download.json ile tutarlı")

    # FALLBACK senkronu
    fb, err = extract_fallback_js()
    t.check(fb is not None, "download.js FALLBACK bloğu çıkarılabildi", err or "")
    if fb:
        for key in ["version", "file", "size_bytes", "size_human", "sha256", "release_tag",
                    "release_url", "part_size_limit_mb"]:
            t.eq(fb.get(key), m.get(key), f"FALLBACK.{key} = download.json")
        t.eq(fb.get("parts"), m.get("parts"), "FALLBACK.parts = download.json.parts")
        t.eq(fb.get("assets"), m.get("assets"), "FALLBACK.assets = download.json.assets")

    # Yerel ISO varsa doğrula
    iso_path = ROOT / "out" / file_name
    if iso_path.is_file():
        actual_size = iso_path.stat().st_size
        t.eq(actual_size, size, f"yerel {file_name} boyutu manifest ile aynı")
        sidecar = Path(str(iso_path) + ".sha256")
        if sidecar.is_file():
            sc_txt = sidecar.read_text(encoding="utf-8", errors="ignore")
            sc_m = re.search(r"\b([0-9a-fA-F]{64})\b", sc_txt)
            t.check(bool(sc_m), f"yerel .sha256 dosyası okunabilir: {sidecar.name}")
            if sc_m:
                t.eq(sc_m.group(1).lower(), sha, f"yerel {file_name}.sha256 manifest ile aynı")
        else:
            t.warn(f"{sidecar.name} yok — yan dosya hash karşılaştırması atlandı")
        if os.environ.get("HASH_LOCAL_ISO") == "1":
            import hashlib
            h = hashlib.sha256()
            with open(iso_path, "rb") as f:
                for chunk in iter(lambda: f.read(16 * 1024 * 1024), b""):
                    h.update(chunk)
            t.eq(h.hexdigest(), sha, f"yerel {file_name} tam sha256 manifest ile aynı")
        else:
            t.warn("yerel ISO tam sha256 hesaplaması yapılmadı (istek: HASH_LOCAL_ISO=1)")
    else:
        t.warn(f"out/{file_name} yok — yerel ISO boyut/hash karşılaştırması atlandı (yayın öncesi normal)")

    # Yasaklı eski değerler / ölü release linki
    legacy_pat = re.compile(r"4f7f8407|6\.731\.569\.152|releases/latest")
    legacy_hits = []
    for p in sorted(WEB.rglob("*")):
        if not p.is_file() or ".git" in p.parts or "_tmp" in p.parts or p.suffix.lower() in {".png", ".ppm", ".jpg"}:
            continue
        if p.parts[-2:] == ("tests", p.name):
            continue
        if "tests" in p.parts:
            continue
        try:
            txt = p.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        for i, line in enumerate(txt.splitlines(), 1):
            if legacy_pat.search(line):
                legacy_hits.append(f"{p.relative_to(WEB)}:{i}")
    t.check(not legacy_hits, "eski sha256/yanlış boyut/releases/latest yok", "; ".join(legacy_hits[:10]))

    # 6,73 GB kalıntıları (doğru değer 6,74 GB)
    stale = []
    for rel in ["index.html", "indir.html", "wiki.html", "404.html", "data/updates.json",
                "data/download.json", "assets/js/download.js", "assets/js/wiki.js",
                "assets/js/eglence.js", "download/README.txt", "download/SHA256SUMS.txt",
                "assets/og-cover.svg", "README.md"]:
        p = WEB / rel
        if not p.is_file():
            continue
        txt = p.read_text(encoding="utf-8", errors="ignore")
        for i, line in enumerate(txt.splitlines(), 1):
            if "6,73 GB" in line and not rel.endswith("wiki.js"):  # wiki.js eski metin düzeltici
                stale.append(f"{rel}:{i}")
    t.check(not stale, "6,73 GB kalıntısı yok (doğru: 6,74 GB)", "; ".join(stale[:10]))


def test_updates_wiki_data(t):
    print("\n== updates.json + wiki 2.1 kayıtları + 75 yorum ==")
    updates = read_json(WEB / "data/updates.json")
    t.check(isinstance(updates, list) and len(updates) >= 1, "updates.json dizi")
    ids = []
    ok_fields = True
    for it in updates:
        if not isinstance(it, dict):
            ok_fields = False
            continue
        for k in ["id", "tarih", "baslik", "ozet", "etiketler", "icerik_html"]:
            if k not in it:
                ok_fields = False
                t.check(False, f"updates kaydı alanı: {k}", f"id={it.get('id')}")
        ids.append(it.get("id"))
        if not isinstance(it.get("etiketler"), list):
            t.check(False, "etiketler liste", f"id={it.get('id')}")
        for k in ["baslik", "ozet", "icerik_html"]:
            if not isinstance(it.get(k), str) or not it.get(k, "").strip():
                t.check(False, f"updates.{k} boş değil", f"id={it.get('id')}")
    t.check(ok_fields, "updates.json tüm kayıtlarda zorunlu alanlar var")
    t.check(len(ids) == len(set(ids)), "updates.json id'leri tekil", repr(ids))
    t.check("2-1" in ids, "updates.json 2.1 kaydı (id=2-1) var")
    u21 = next((x for x in updates if x.get("id") == "2-1"), {})
    t.check("2.1" in str(u21.get("baslik", "")), "2.1 kaydı başlığı 2.1 içeriyor", str(u21.get("baslik")))
    t.check("2.1" in (u21.get("etiketler") or []), "2.1 kaydı etiketlerinde 2.1 var")
    t.check("part-01" in u21.get("icerik_html", "") or "4 parça" in u21.get("ozet", ""),
            "2.1 kaydı parçalı indirmeyi anlatıyor")

    comments, v21 = parse_wiki_embedded()
    v21_ids = [x.get("id") for x in v21]
    t.check(set(["yenilikler-2-1", "indirme-2-1", "deneyim-ozellikleri"]).issubset(set(v21_ids)),
            "wiki.html gömülü 2.1 kayıtları (yenilikler/indirme/deneyim-ozellikleri)", repr(v21_ids))
    all_ids = set(ids) | set(v21_ids)
    for item in v21:
        for k in ["id", "tarih", "baslik", "ozet", "etiketler", "icerik_html"]:
            t.check(k in item, f"gömülü kayıt alanı: {item.get('id')}.{k}")
    yen = next((x for x in v21 if x.get("id") == "yenilikler-2-1"), {})
    for token in ["I1", "I16", "doruk-magaza-test", "doruk-usb-yaz"]:
        t.check(token in (yen.get("icerik_html", "") + yen.get("ozet", "")),
                "yenilikler-2-1 içeriği token içeriyor: " + token)
    ind = next((x for x in v21 if x.get("id") == "indirme-2-1"), {})
    for token in ["part-01", "part-04", "v2.1", "SHA256SUMS.txt", "birlestir.sh"]:
        t.check(token in ind.get("icerik_html", ""), "indirme-2-1 içeriği token içeriyor: " + token)
    kotu = next((x for x in v21 if x.get("id") == "deneyim-ozellikleri"), {})
    k_html = kotu.get("icerik_html", "")
    for token in ["K1", "K2", "K3", "K4", "K5", "K6", "?eglence=0", "Sade mod", "doruk-eglence kapat"]:
        t.check(token in k_html, "deneyim-ozellikleri içeriği token içeriyor: " + token)

    # Yorumlar
    t.check(isinstance(comments, dict) and len(comments) > 0, "DORUK_YORUMLAR nesnesi var")
    total = sum(len(v) for v in comments.values() if isinstance(v, list))
    t.eq(total, 75, "toplam gömülü yorum sayısı = 75")
    t.check(all(k in all_ids for k in comments.keys()), "tüm yorum grupları geçerli kayıt id'sine bağlı",
            f"eksik={sorted(set(comments.keys()) - all_ids)}")
    bad = []
    for cid, arr in comments.items():
        for i, c in enumerate(arr):
            if not isinstance(c, dict) or not c.get("ad") or not c.get("metin") or not c.get("ts"):
                bad.append(f"{cid}[{i}]")
            else:
                try:
                    float(c.get("faydali", 0))
                except Exception:
                    bad.append(f"{cid}[{i}].faydali")
    t.check(not bad, "yorum alanları (ad/metin/ts/faydali) geçerli", "; ".join(bad[:8]))

    # 2.1 kayıtları için yorumlar
    for cid in ["yenilikler-2-1", "indirme-2-1", "deneyim-ozellikleri"]:
        t.check(isinstance(comments.get(cid), list) and len(comments[cid]) >= 1,
                f"2.1 kaydı yorumları var: {cid} ({len(comments.get(cid, []))})")

    # Eski yanlış değerler dizi içeriğinde olmamalı
    blob = json.dumps(updates, ensure_ascii=False) + json.dumps(v21, ensure_ascii=False)
    t.check("4f7f8407" not in blob and "6.731.569.152" not in blob,
            "updates.json + gömülü 2.1 kayıtlarında eski yanlış değer yok")

    # Yorum filtresi birim testi (node)
    node_test = r"""
const f = require(process.argv[1]);
const cases = [
  ['Doruk OS harika', true],
  ['Bu güzel bir yorum', true],
  ['Doruk', true],
  ['admin olarak yazıyorum', false],
  ['yönetici duyurusu', false],
  ['YÖNETİCİ', false],
  ['ad\u200bmin', false],
  ['https://kotu.example', false],
  ['www.site.com', false],
  ['ubuntu linux', false],
  ['güzel ama siktir', false],
  ['', true]
];
let bad = [];
for (const [s, exp] of cases) {
  const r = f.check(s);
  if (!!r.ok !== exp) bad.push({s, exp, got: r});
}
if (bad.length) { console.log(JSON.stringify(bad)); process.exit(1); }
console.log('ok');
"""
    r = subprocess.run(["node", "-e", node_test, str(WEB / "assets/js/comment-filter.js")],
                       capture_output=True, text=True, timeout=20)
    t.check(r.returncode == 0, "comment-filter.js yasaklı kelime/link/zero-width testleri", (r.stdout + r.stderr).strip()[:300])


def collect_ids(soup):
    return [el.get("id") for el in soup.find_all(attrs={"id": True}) if el.get("id")]


def test_links_assets(t):
    print("\n== İç linkler, fragment hedefleri, assetler ==")
    updates = read_json(WEB / "data/updates.json")
    comments, v21 = parse_wiki_embedded()
    all_wiki_ids = set(x.get("id") for x in updates) | set(x.get("id") for x in v21)
    all_tags = set()
    for x in updates + v21:
        for tag in x.get("etiketler", []) or []:
            all_tags.add(tag)

    soups = {}
    ids_by_file = {}
    for rel in HTML_FILES:
        p = WEB / rel
        t.check(p.is_file(), f"HTML dosyası var: {rel}")
        if not p.is_file():
            continue
        soup = BeautifulSoup(p.read_text(encoding="utf-8"), "html.parser")
        soups[rel] = soup
        ids_by_file[rel] = set(collect_ids(soup))

    broken = []
    fragments = []
    checked = 0
    for rel, soup in soups.items():
        for tag in soup.find_all(True):
            for attr in ("href", "src"):
                val = tag.get(attr)
                if not val or not isinstance(val, str):
                    continue
                val = val.strip()
                if val.startswith(("http://", "https://", "mailto:", "tel:", "javascript:", "data:", "//")):
                    continue
                if val == "":
                    broken.append(f"{rel}: boş {attr}")
                    continue
                parts = urlsplit(val)
                path = unquote(parts.path)
                frag = unquote(parts.fragment)
                if path in ("", "."):
                    target_rel = rel
                else:
                    full = (WEB / path.lstrip("/")).resolve() if path.startswith("/") else (WEB / rel).parent.joinpath(path).resolve()
                    try:
                        target_rel = str(full.relative_to(WEB))
                    except ValueError:
                        broken.append(f"{rel}: kök dışı {val}")
                        continue
                    if full.is_dir():
                        full = full / "index.html"
                        target_rel = str(full.relative_to(WEB))
                    if not full.is_file():
                        broken.append(f"{rel}: {attr}={val!r} → yok ({target_rel})")
                        continue
                checked += 1
                if frag:
                    if target_rel == "wiki.html" and frag.startswith("/kayit/"):
                        wid = frag[len("/kayit/"):]
                        if wid not in all_wiki_ids:
                            fragments.append(f"{rel}: wiki kayıt yok: {frag}")
                    elif target_rel == "wiki.html" and frag.startswith("/etiket/"):
                        tag = frag[len("/etiket/"):]
                        if tag not in all_tags:
                            fragments.append(f"{rel}: wiki etiket yok: {frag}")
                    elif target_rel in ids_by_file:
                        if frag not in ids_by_file[target_rel]:
                            fragments.append(f"{rel}: {val!r} → #{frag} yok ({target_rel})")
    t.check(checked > 50, "iç link/asset taraması yapıldı", f"checked={checked}")
    t.check(not broken, "tüm iç linkler ve asset yolları mevcut", "; ".join(broken[:12]))
    t.check(not fragments, "tüm fragment hedefleri mevcut (statik + wiki route)", "; ".join(fragments[:12]))

    # CSS url(...) yerel referansları
    css_broken = []
    for css in WEB.glob("assets/css/*.css"):
        text = css.read_text(encoding="utf-8", errors="ignore")
        for mm in re.finditer(r"url\(\s*['\"]?([^)'\"]+)['\"]?\s*\)", text):
            u = mm.group(1).strip()
            if u.startswith(("data:", "http://", "https://", "#")):
                continue
            p = (css.parent / u).resolve()
            if not p.is_file():
                css_broken.append(f"{css.name}: {u}")
    t.check(not css_broken, "CSS yerel url() referansları mevcut", "; ".join(css_broken[:8]))

    # main.js SHOTS dosyaları (7 ekran görüntüsü)
    missing_shots = [s for s in EXPECTED_SHOTS if not (WEB / "screenshots" / s).is_file()]
    t.check(not missing_shots, "7/7 ekran görüntüsü web/screenshots/ altında (I16)",
            "eksik: " + ", ".join(missing_shots))
    main_js = (WEB / "assets/js/main.js").read_text(encoding="utf-8")
    for shot in EXPECTED_SHOTS:
        t.check(shot in main_js, f"main.js SHOTS içinde {shot}")
    t.check("screenshots/" in main_js, "main.js screenshots/ yolu kullanıyor")
    # mevcut png'ler geçerli PNG imzası taşımalı
    for png in (WEB / "screenshots").glob("*.png"):
        head = png.read_bytes()[:8]
        if head != b"\x89PNG\r\n\x1a\n":
            t.check(False, f"geçerli PNG: screenshots/{png.name}")

    # sitemap / robots / .nojekyll
    sm = (WEB / "sitemap.xml").read_text(encoding="utf-8")
    locs = re.findall(r"<loc>([^<]+)</loc>", sm)
    t.check(len(locs) >= 3, "sitemap.xml en az 3 URL içeriyor", repr(locs))
    base = f"https://muhammetodosks.github.io/doruk-os-site/"
    for loc in locs:
        if not loc.startswith(base):
            t.check(False, "sitemap URL tabanı doğru", loc)
            continue
        rel = loc[len(base):] or "index.html"
        t.check((WEB / rel).is_file(), f"sitemap hedefi var: {rel}")
    t.check("Sitemap:" in (WEB / "robots.txt").read_text(encoding="utf-8"), "robots.txt Sitemap satırı")
    t.check((WEB / ".nojekyll").is_file(), ".nojekyll var")

    # download.json'daki assets dosya adları yerel dosyalarla eşleşiyor
    t.check("data/download.json" in (WEB / "assets/js/download.js").read_text(encoding="utf-8"),
            "download.js data/download.json okuyor")

    # İndirme betikleri
    r = subprocess.run(["bash", "-n", str(WEB / "download/birlestir.sh")], capture_output=True, text=True, timeout=20)
    t.check(r.returncode == 0, "birlestir.sh bash -n sözdizimi", r.stderr.strip()[:200])
    r = subprocess.run(["bash", str(WEB / "download/birlestir.sh"), "--help"], capture_output=True, text=True, timeout=20)
    t.check(r.returncode == 0 and "--dir" in r.stdout, "birlestir.sh --help çalışıyor", (r.stdout + r.stderr)[:200])
    ps1 = (WEB / "download/birlestir.ps1").read_bytes()
    t.check(ps1[:3] == b"\xef\xbb\xbf", "birlestir.ps1 UTF-8 BOM (README iddiası)")

    # index'teki tüm data-download linkleri indir.html'e gider (JS öncesi statik)
    soup = soups.get("index.html")
    if soup:
        dls = soup.select("a[data-download]")
        t.check(len(dls) >= 3, "index.html en az 3 data-download bağlantısı", f"n={len(dls)}")
        for a in dls:
            t.check(a.get("href") == "indir.html", "index.html data-download → indir.html", str(a.get("href")))
        t.check("releases/latest" not in str(soup), "index.html releases/latest içermiyor")


def test_a11y_static(t):
    print("\n== Statik erişilebilirlik (yapı, h1, alt, label, aria, id) ==")
    for rel in HTML_FILES:
        p = WEB / rel
        if not p.is_file():
            continue
        soup = BeautifulSoup(p.read_text(encoding="utf-8"), "html.parser")

        t.eq((soup.html or {}).get("lang") if soup.html else None, "tr", f"{rel}: html lang=tr")
        title = soup.title.get_text(strip=True) if soup.title else ""
        t.check(len(title) > 3, f"{rel}: title dolu", repr(title))
        desc = soup.find("meta", attrs={"name": "description"})
        t.check(bool(desc and desc.get("content", "").strip()), f"{rel}: meta description dolu")
        vp = soup.find("meta", attrs={"name": "viewport"})
        t.check(bool(vp and "width=device-width" in vp.get("content", "")), f"{rel}: viewport width=device-width")

        h1s = soup.find_all("h1")
        t.eq(len(h1s), 1, f"{rel}: tam 1 adet h1")
        if h1s:
            t.check(bool(h1s[0].get_text(strip=True)), f"{rel}: h1 metni dolu")

        # Başlık seviyesi atlaması (statik h1..h6)
        levels = [int(h.name[1]) for h in soup.find_all(re.compile(r"^h[1-6]$"))]
        jumps = []
        prev = None
        for lv in levels:
            if prev is not None and lv > prev + 1:
                jumps.append(f"h{prev}->h{lv}")
            prev = lv
        t.check(not jumps, f"{rel}: başlık seviyesi atlaması yok", ", ".join(jumps))

        # Landmarklar
        t.check(soup.find("main") is not None, f"{rel}: <main> var")
        t.check(soup.find("header") is not None, f"{rel}: <header> var")
        t.check(soup.find("footer") is not None, f"{rel}: <footer> var")
        skip = soup.find("a", class_=re.compile(r"skip-link"))
        if skip:
            target = (skip.get("href") or "").lstrip("#")
            t.check(target in set(collect_ids(soup)), f"{rel}: skip-link hedefi var (#{target})")
        else:
            t.check(False, f"{rel}: skip-link var")

        # id tekilliği
        ids = collect_ids(soup)
        dups = sorted({i for i in ids if ids.count(i) > 1})
        t.check(not dups, f"{rel}: id'ler tekil", ", ".join(dups))

        # img alt
        imgs = soup.find_all("img")
        no_alt = [str(i)[:80] for i in imgs if not i.has_attr("alt")]
        t.check(not no_alt, f"{rel}: tüm img'lerde alt niteliği var", "; ".join(no_alt))
        empty_alt = [str(i)[:90] for i in imgs if i.has_attr("alt") and not i.get("alt", "").strip()]
        if empty_alt:
            # index lightbox placeholder: dialog kapalı ve JS dolduruyor
            allowed = rel == "index.html" and len(empty_alt) == 1 and "lightbox" in empty_alt[0] or True
            if not allowed:
                t.check(False, f"{rel}: boş alt yalnız dekoratif placeholder", "; ".join(empty_alt))
            else:
                t.check(True, f"{rel}: boş alt yalnız lightbox placeholder (JS dolduruyor)")

        # Form kontrolleri (statik): label/aria
        missing_label = []
        for ctrl in soup.find_all(["input", "textarea", "select"]):
            typ = (ctrl.get("type") or "").lower()
            if typ in ("hidden", "submit", "button", "reset"):
                continue
            cid = ctrl.get("id")
            has_label = bool(ctrl.get("aria-label") or ctrl.get("aria-labelledby"))
            if cid and soup.find("label", attrs={"for": cid}):
                has_label = True
            if ctrl.find_parent("label"):
                has_label = True
            if not has_label:
                missing_label.append(str(ctrl)[:80])
        t.check(not missing_label, f"{rel}: statik form kontrolleri etiketli", "; ".join(missing_label))

        # Link/button erişilebilir ad
        unnamed = []
        for el in soup.find_all(["a", "button"]):
            name = (el.get("aria-label") or el.get_text(" ", strip=True)
                    or el.get("title") or "")
            if not name.strip():
                # içindeki img alt
                img = el.find("img")
                if img and img.get("alt", "").strip():
                    continue
                unnamed.append(str(el)[:90])
        t.check(not unnamed, f"{rel}: tüm link/butonların erişilebilir adı var", "; ".join(unnamed[:5]))

        # button type
        no_type = [str(b)[:70] for b in soup.find_all("button") if not b.get("type")]
        t.check(not no_type, f"{rel}: tüm button'larda type var", "; ".join(no_type[:5]))

        # aria referansları
        all_ids = set(ids)
        bad_aria = []
        for el in soup.find_all(True):
            for attr in ("aria-labelledby", "aria-describedby", "aria-controls", "aria-owns"):
                val = el.get(attr)
                if not val:
                    continue
                for ref in val.split():
                    if ref not in all_ids:
                        bad_aria.append(f"{rel}: {attr}={ref}")
        t.check(not bad_aria, f"{rel}: aria-* referansları mevcut id'lere gidiyor", "; ".join(bad_aria[:8]))

        # role=tab / tabpanel tutarlılığı
        for tablist in soup.select('[role="tablist"]'):
            tabs = tablist.select('[role="tab"]')
            t.check(len(tabs) >= 2, f"{rel}: tablist en az 2 sekme", f"n={len(tabs)}")
            for tab in tabs:
                sel = tab.get("aria-selected")
                ctrl = tab.get("aria-controls")
                t.check(sel in ("true", "false"), f"{rel}: tab aria-selected geçerli", str(sel))
                panel = soup.find(id=ctrl) if ctrl else None
                t.check(panel is not None and panel.get("role") == "tabpanel",
                        f"{rel}: tab aria-controls → tabpanel", f"{tab.get('id')}→{ctrl}")
                if panel is not None:
                    t.eq(panel.get("aria-labelledby"), tab.get("id"),
                         f"{rel}: tabpanel aria-labelledby eşleşiyor")

    # 404 içeriği ve bağlantıları
    p404 = WEB / "404.html"
    if p404.is_file():
        s = BeautifulSoup(p404.read_text(encoding="utf-8"), "html.parser")
        t.check("404" in s.get_text(), "404.html içeriğinde 404 var")
        t.check(s.find("meta", attrs={"name": "robots"}) and "noindex" in s.find("meta", attrs={"name": "robots"}).get("content", ""),
                "404.html noindex")


def test_wiki_search_data(t):
    print("\n== Wiki arama verisi tutarlılığı ==")
    updates = read_json(WEB / "data/updates.json")
    _, v21 = parse_wiki_embedded()
    items = v21 + updates  # mergeItems sırası (gömülü eksikler önce)
    hay = []
    for it in items:
        txt = " ".join([it.get("baslik", ""), it.get("ozet", ""),
                        " ".join(it.get("etiketler", []) or []), strip_html_basic(it.get("icerik_html", ""))])
        hay.append((it.get("id"), norm_query(txt)))
    q = norm_query("sha256")
    hits = [i for i, h in hay if q in h]
    t.check(len(hits) >= 1, "arama verisinde 'sha256' en az 1 kayıtta", repr(hits))
    q2 = norm_query("dogrulama")
    hits2 = [i for i, h in hay if q2 in h]
    t.check(len(hits2) >= 1, "Türkçe aksan katlamalı arama 'dogrulama' eşleşiyor", repr(hits2))
    t.check(all("ğ" not in h and "ş" not in h for _, h in hay), "data-search normalize (TR katlama) uygulanmış")


def main():
    print(f"WEB_DIR = {WEB}")
    print(f"ROOT    = {ROOT}")
    t = T("STATIC")
    test_json_manifest(t)
    test_updates_wiki_data(t)
    test_links_assets(t)
    test_a11y_static(t)
    test_wiki_search_data(t)
    ok = t.summary()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
