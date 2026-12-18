#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Doruk OS web — Playwright/Chromium uçtan uca testler (D22 dev-web-tests).

Kapsam:
  * indir.html: 3 adım, JSON'dan üretim, kopyala, K2 3'lü modal+odak+Esc,
    ?eglence=0 / localStorage bypass, GitHub API canlı+önbellek+fallback
  * eglence balonu: 25 sn aralık / 5 sn görünme, Sade mod, ?eglence=0,
    reduced-motion, odak çalma yok, kapatma düğmesi yok
  * K3 galeri: gerçek dosyalar, 7 kart (simüle), rastgele sıra + kart/lightbox eşleşmesi,
    Sade modda 01→07 sabit sıra
  * wiki: 2.1 kayıtları, 75 yorum, etiket filtresi, `/` arama, deep-link,
    yorum formu doğrulama/filtre/XSS/kalıcılık
  * a11y: h1, img alt, form label, aria referansları, yapı, 360/390/430 px yatay taşma yok
  * reduced-motion, 404

Çalıştırma: BASE_URL=http://127.0.0.1:PORT/ python3 web/tests/test_browser.py
Çıkış kodu: 0 = tüm testler PASS, 1 = en az bir FAIL.
"""
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
WEB = Path(os.environ.get("WEB_DIR", HERE.parent)).resolve()
BASE = os.environ.get("BASE_URL", "http://127.0.0.1:8765/")
if not BASE.endswith("/"):
    BASE += "/"

API_GLOB = "https://api.github.com/repos/muhammetodosks/doruk-os-site/releases/tags/*"
GH_DOWNLOAD_GLOB = "https://github.com/muhammetodosks/doruk-os-site/releases/download/*"

PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)

SHOTS = [
    ("01-boot.png", "Önyükleme menüsü", "GRUB’da “Doruk OS 2.1 — Dene veya Kur”; hibrit BIOS + UEFI."),
    ("02-gdm.png", "Giriş ekranı", "GDM’de Doruk logosu, oturum ve güç seçenekleri."),
    ("03-firstboot.png", "İlk açılış", "Doruk OS Karşılama: dil ve saat adımları."),
    ("04-desktop.png", "Masaüstü", "GNOME 46, stok Yaru teması; özel duvar kâğıdı yok."),
    ("05-magaza.png", "Doruk Mağaza", "Flathub ve Snap tek arayüzde; arama, kur, kaldır."),
    ("06-terminal.png", "Terminal", "dorukd, memflowd ve doruk-powerd servislerinin durumu."),
    ("07-doruk-info.png", "Hakkında", "Sürüm, taban ve sistem bilgisi tek ekranda."),
]
SHOT_MAP = {f: (t, d) for f, t, d in SHOTS}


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


def default_route(route):
    url = route.request.url
    if url.startswith(BASE):
        route.continue_()
    elif "api.github.com/repos/muhammetodosks/doruk-os-site/releases/tags/" in url:
        route.fulfill(status=404, content_type="application/json",
                      body='{"message":"Not Found"}', headers={"access-control-allow-origin": "*"})
    elif url.startswith("https://github.com/"):
        route.fulfill(status=200, content_type="text/html; charset=utf-8",
                      body="<!doctype html><title>stub</title><h1 id='stub'>github stub</h1>")
    elif url.startswith("https://cdn.jsdelivr.net/"):
        route.fulfill(status=200, content_type="application/javascript", body="/* blocked cdn */")
    else:
        route.fulfill(status=200, content_type="application/json", body="{}",
                      headers={"access-control-allow-origin": "*"})


def new_context(browser, **kw):
    kwargs = dict(viewport={"width": 1280, "height": 900}, locale="tr-TR",
                  reduced_motion="reduce")
    kwargs.update(kw)
    ctx = browser.new_context(**kwargs)
    ctx.set_default_timeout(9000)
    ctx.route("**/*", default_route)
    try:
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE.rstrip("/"))
    except Exception:
        pass
    return ctx


def track_errors(page):
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    return errs


def wait_parts(page, n=4):
    page.wait_for_function(
        "n => document.querySelectorAll('#partsBody a[data-download]').length === n", arg=n)
    page.wait_for_function(
        "() => !document.querySelector('#dataSourceNote') || document.querySelector('#dataSourceNote').hidden || "
        "document.querySelector('#dataSourceNote').textContent.length > 0")


def api_handler(requests, assets, status=200):
    def handler(route):
        requests.append(route.request.url)
        if status != 200:
            route.fulfill(status=status, content_type="application/json",
                          body=json.dumps({"message": "HTTP %d" % status}),
                          headers={"access-control-allow-origin": "*"})
        else:
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps({"tag_name": "v2.1", "assets": assets}),
                          headers={"access-control-allow-origin": "*"})
    return handler


def parts_assets(counts):
    out = []
    for i, c in enumerate(counts, 1):
        out.append({"name": f"doruk-os-2.1-amd64.iso.part-{i:02d}", "download_count": c})
    out.append({"name": "SHA256SUMS.txt", "download_count": 99999})
    return out


def expected_indir_binds(m):
    parts = m["parts"]
    sha = m["sha256"]
    sizes = sorted({p["bytes"] for p in parts})
    if len(sizes) == 1:
        part_size = tr_int(sizes[0]) + " bayt"
    else:
        part_size = tr_int(sizes[0]) + "–" + tr_int(sizes[-1]) + " bayt"
    gib = tr_dec(m["size_bytes"] / 1073741824, 2) + " GiB"
    human = m.get("size_human") or (tr_dec(m["size_bytes"] / 1e9, 2) + " GB")
    return {
        "version": m["version"],
        "file": m["file"],
        "sha256": sha,
        "shaShort": sha[:8] + "…" + sha[-5:],
        "sizeBytes": tr_int(m["size_bytes"]),
        "sizeHuman": human,
        "sizeGiB": gib,
        "sizeSummary": tr_int(m["size_bytes"]) + " bayt · " + human + " (" + gib + ")",
        "partCount": str(len(parts)),
        "partSize": part_size,
        "release_tag": m["release_tag"],
    }


# ---------------------------------------------------------------- indir.html

def test_indir_render(browser, t):
    m = json.loads((WEB / "data/download.json").read_text(encoding="utf-8"))
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    reqs = []
    page.route(API_GLOB, api_handler(reqs, parts_assets([12000, 11000, 10000, 9000])))
    local_bad = []

    def on_resp(resp):
        if resp.url.startswith(BASE) and resp.status >= 400:
            local_bad.append(f"{resp.status} {resp.url}")
    page.on("response", on_resp)

    page.goto(BASE + "indir.html")
    wait_parts(page, len(m["parts"]))

    t.eq(page.locator("h1").count(), 1, "indir: tek h1")
    t.check(bool(page.title().strip()), "indir: title dolu")
    t.check(len(local_bad) == 0, "indir: yerel 4xx/5xx istek yok", "; ".join(local_bad[:5]))
    t.check(page.locator("#dataSourceNote").is_hidden(), "indir: normal yüklemede fallback notu gizli")

    # Tüm [data-bind] alanları JSON'dan
    exp = expected_indir_binds(m)
    binds = page.eval_on_selector_all(
        "[data-bind]", "els => els.map(e => [e.getAttribute('data-bind'), e.textContent.trim()])")
    mism = []
    for key, val in binds:
        if key in exp and val != exp[key]:
            mism.append(f"{key}: {val!r} != {exp[key]!r}")
    t.check(not mism, "indir: tüm data-bind alanları download.json ile aynı", "; ".join(mism[:6]))
    t.check(len(binds) > 20, "indir: data-bind alanları sayısı > 20", f"n={len(binds)}")
    t.eq(page.locator("#shaValue").inner_text().strip(), m["sha256"], "indir: shaValue = manifest sha256")
    t.eq(page.locator("#expectedBytes").inner_text().strip(), tr_int(m["size_bytes"]),
         "indir: beklenen bayt sayısı (tr-TR biçim)")

    # Parça tablosu
    rows = page.eval_on_selector_all("#partsBody tr", """rows => rows.map(r => {
        const c = r.querySelectorAll('td');
        const a = r.querySelector('a[data-download]');
        return {name: c[0]?.innerText.trim(), size: c[1]?.innerText.trim(), sha: c[2]?.innerText.trim(),
                href: a?.getAttribute('href'), part: a?.getAttribute('data-part'),
                label: a?.getAttribute('aria-label'), dl: a?.hasAttribute('data-download')};
    })""")
    t.eq(len(rows), len(m["parts"]), "indir: parça satırı sayısı = parts uzunluğu")
    for i, (row, part) in enumerate(zip(rows, m["parts"])):
        t.eq(row["name"], part["name"], f"indir: parça {i+1} adı JSON'dan")
        t.eq(row["size"], tr_int(part["bytes"]) + " bayt", f"indir: parça {i+1} boyutu JSON'dan")
        exp_sha = part["sha256"] if part.get("sha256") else "yayın sonrası"
        t.eq(row["sha"], exp_sha, f"indir: parça {i+1} sha256 durumu")
        t.eq(row["href"], part["url"], f"indir: parça {i+1} URL JSON'dan")
        t.eq(row["part"], part["name"], f"indir: parça {i+1} data-part")
        t.check(bool(row["dl"]), f"indir: parça {i+1} data-download var")
        t.check(part["name"] in (row["label"] or ""), f"indir: parça {i+1} aria-label adı içeriyor")

    # Komutlar JSON'dan
    names = " ".join(p["name"] for p in m["parts"])
    f = m["file"]
    cmds = {
        "mergeCmdLinux": f"cat {names} > {f}\nsha256sum {f}",
        "mergeCmdMac": f"cat {names} > {f}\nshasum -a 256 {f}",
        "verifyHashLinux": f"sha256sum {f}",
        "verifySizeLinux": f"stat -c '%s' {f}",
        "verifyHashMac": f"shasum -a 256 {f}",
        "verifySizeMac": f"stat -f '%z' {f}",
        "verifyHashWindows": f"(Get-FileHash .\\{f} -Algorithm SHA256).Hash.ToLower()",
        "verifySizeWindows": f"(Get-Item .\\{f}).Length",
        "ddCmdLinux": f"sudo dd if={f} of=/dev/sdX bs=4M status=progress oflag=sync",
        "ddCmdMac": f"sudo dd if={f} of=/dev/rdiskN bs=4m",
    }
    for cid, expected in cmds.items():
        t.eq(page.locator("#" + cid).inner_text().strip(), expected, f"indir: #{cid} JSON'dan üretildi")
    win_cmd = page.locator("#mergeCmdWindows").inner_text()
    for p in m["parts"]:
        t.check(f'"{p["name"]}"' in win_cmd, f"indir: Windows birleştirme komutu {p['name']} içeriyor")

    # Linkler
    link_mism = []
    for item in page.eval_on_selector_all(
            "[data-bind-href]", "els => els.map(e => [e.getAttribute('data-bind-href'), e.getAttribute('href')])"):
        key, href = item
        val = m.get("assets", {}).get(key.split(".")[-1])
        if href != val:
            link_mism.append(f"{key}: {href} != {val}")
    t.check(not link_mism, "indir: data-bind-href linkleri manifest assets URL'leri", "; ".join(link_mism[:5]))
    rel_hrefs = page.eval_on_selector_all("[data-release-link]", "els => els.map(e => e.getAttribute('href'))")
    t.check(len(rel_hrefs) >= 2 and all(h == m["release_url"] for h in rel_hrefs),
            "indir: tüm data-release-link → manifest release_url", repr(rel_hrefs))
    t.eq(page.locator("#downloadPrimary").get_attribute("href"), m["release_url"],
         "indir: ana indirme düğmesi → manifest release_url")

    # 3 adım
    steps = page.locator("[data-step-link]")
    t.eq(steps.count(), 3, "indir: 3 adım bağlantısı")
    step_titles = page.eval_on_selector_all("[data-step-link] .step__title", "els => els.map(e => e.textContent.trim())")
    t.eq(step_titles, ["İndir", "Doğrula", "USB'ye yaz"], "indir: adım başlıkları İndir→Doğrula→USB'ye yaz")
    for sid in ["adim-1", "adim-2", "adim-3"]:
        t.check(page.locator("#" + sid).count() == 1, f"indir: #{sid} bölümü var")
    page.locator('[data-step-link="adim-2"]').click()
    page.wait_for_timeout(100)
    cur = page.eval_on_selector_all('[data-step-link][aria-current="step"]', "els => els.map(e => e.dataset.stepLink)")
    t.eq(cur, ["adim-2"], "indir: adım tıklaması aria-current=step günceller")

    # Sekmeler klavye
    page.locator("#merge-tab-linux").focus()
    page.keyboard.press("ArrowRight")
    t.eq(page.evaluate("document.activeElement.id"), "merge-tab-macos", "indir: ArrowRight macOS sekmesine geçer")
    t.eq(page.locator("#merge-tab-macos").get_attribute("aria-selected"), "true", "indir: macOS aria-selected=true")
    t.check(page.locator("#merge-panel-macos").is_visible(), "indir: macOS paneli görünür")
    t.check(page.locator("#merge-panel-linux").is_hidden(), "indir: Linux paneli gizli")
    t.check("macOS" in page.locator("#tabLive").inner_text(), "indir: sekme değişimi aria-live duyuruldu")
    page.keyboard.press("End")
    t.eq(page.evaluate("document.activeElement.id"), "merge-tab-windows", "indir: End Windows sekmesi")
    page.keyboard.press("Home")
    t.eq(page.evaluate("document.activeElement.id"), "merge-tab-linux", "indir: Home Linux sekmesi")
    page.locator("#verify-tab-macos").click()
    t.check(page.locator("#verify-panel-macos").is_visible(), "indir: doğrulama macOS paneli açıldı")
    t.check(page.locator("#merge-panel-linux").is_visible(), "indir: birleştirme sekmesi bağımsız (Linux açık)")

    # Kopyala
    btn = page.locator('[data-copy-target="#mergeCmdLinux"]')
    btn.click()
    page.wait_for_timeout(250)
    clip = page.evaluate("navigator.clipboard.readText().catch(e => 'ERR:' + e.message)")
    t.eq(clip, cmds["mergeCmdLinux"], "indir: birleştirme komutu panoya kopyalandı")
    t.check("Kopyalandı" in btn.inner_text(), "indir: kopyalama düğmesi geri bildirimi", btn.inner_text())
    t.check("Panoya kopyalandı" in page.locator("#copyLive").inner_text(),
            "indir: kopyalama aria-live duyurusu", page.locator("#copyLive").inner_text())
    btn_sha = page.locator('[data-copy-target="#expectedSha"]')
    btn_sha.click()
    page.wait_for_timeout(250)
    t.eq(page.evaluate("navigator.clipboard.readText().catch(e => 'ERR:' + e.message)"), m["sha256"],
         "indir: beklenen sha256 panoya kopyalandı")

    # GitHub API sayacı
    page.wait_for_function("() => document.querySelector('#releaseDownloadCount').textContent.trim() === '42.000'")
    t.eq(page.locator("#releaseDownloadCount").inner_text().strip(), "42.000",
         "indir: API indirme sayacı 4 parça toplamı (42.000), SHA256SUMS hariç")
    t.check("canlı" in page.locator("#releaseCountNote").inner_text().lower(),
            "indir: sayaç notu canlı", page.locator("#releaseCountNote").inner_text())
    cache = page.evaluate("JSON.parse(sessionStorage.getItem('dorukReleaseCount:v2.1') || 'null')")
    t.check(bool(cache) and cache.get("total") == 42000, "indir: sayaç sessionStorage cache yazıldı", repr(cache))
    t.eq(len(reqs), 1, "indir: API'ye tek istek")

    t.check(not errs, "indir: pageerror yok", "; ".join(errs[:3]))
    ctx.close()


def test_indir_json_driven(browser, t):
    fake = {
        "version": "9.9",
        "file": "doruk-os-9.9-amd64.iso",
        "size_bytes": 4444444444,
        "size_human": "4,44 GB",
        "sha256": "a" * 64,
        "release_tag": "v9.9",
        "release_url": "https://example.invalid/releases/tag/v9.9",
        "part_size_limit_mb": 1700,
        "parts": [
            {"name": "doruk-os-9.9-amd64.iso.part-01", "bytes": 2222222222, "sha256": "b" * 64,
             "url": "https://example.invalid/releases/download/v9.9/doruk-os-9.9-amd64.iso.part-01"},
            {"name": "doruk-os-9.9-amd64.iso.part-02", "bytes": 2222222222, "sha256": "c" * 64,
             "url": "https://example.invalid/releases/download/v9.9/doruk-os-9.9-amd64.iso.part-02"},
        ],
        "assets": {
            "SHA256SUMS": "https://example.invalid/releases/download/v9.9/SHA256SUMS.txt",
            "birlestir_sh": "https://example.invalid/releases/download/v9.9/birlestir.sh",
            "birlestir_ps1": "https://example.invalid/releases/download/v9.9/birlestir.ps1",
        },
    }
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.route("**/data/download.json", lambda r: r.fulfill(
        status=200, content_type="application/json", body=json.dumps(fake)))
    page.route(API_GLOB, api_handler([], [{"name": "doruk-os-9.9-amd64.iso.part-01", "download_count": 5},
                                           {"name": "doruk-os-9.9-amd64.iso.part-02", "download_count": 7}]))
    page.goto(BASE + "indir.html")
    wait_parts(page, 2)

    t.eq(page.locator("#shaValue").inner_text().strip(), "a" * 64, "indir JSON: sha256 sahte manifestten")
    t.eq(page.locator("#expectedBytes").inner_text().strip(), "4.444.444.444", "indir JSON: bayt sahte manifestten")
    t.check("9.9" in page.locator("h1").inner_text(), "indir JSON: sürüm 9.9 başlıkta", page.locator("h1").inner_text())
    part_names = page.eval_on_selector_all(".part-name", "els => els.map(e => e.textContent)")
    t.eq(part_names, ["doruk-os-9.9-amd64.iso.part-01", "doruk-os-9.9-amd64.iso.part-02"],
         "indir JSON: parça adları sahte manifestten")
    part_shas = page.eval_on_selector_all(".part-sha", "els => els.map(e => e.textContent)")
    t.eq(part_shas, ["b" * 64, "c" * 64], "indir JSON: parça sha256 sahte manifestten")
    t.check("doruk-os-9.9-amd64.iso.part-01" in page.locator("#mergeCmdLinux").inner_text()
            and "doruk-os-9.9-amd64.iso" in page.locator("#ddCmdLinux").inner_text(),
            "indir JSON: komutlar sahte manifestten üretildi")
    t.eq(page.locator('[data-bind-href="assets.birlestir_sh"]').first.get_attribute("href"),
         fake["assets"]["birlestir_sh"], "indir JSON: yardımcı dosya href sahte manifestten")
    t.eq(page.locator("#downloadPrimary").get_attribute("href"), fake["release_url"],
         "indir JSON: birincil indirme href sahte release_url")
    page.wait_for_function("() => document.querySelector('#releaseDownloadCount').textContent.trim() === '12'")
    t.eq(page.locator("#releaseDownloadCount").inner_text().strip(), "12", "indir JSON: sayaç sahte API'den")
    t.check(page.locator("#dataSourceNote").is_hidden(), "indir JSON: başarılı fetch'te fallback notu yok")
    t.check(not errs, "indir JSON: pageerror yok", "; ".join(errs[:3]))
    ctx.close()


def test_indir_api_cache_fallback(browser, t):
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    reqs = []
    page.route(API_GLOB, api_handler(reqs, parts_assets([12000, 11000, 10000, 9000])))
    page.goto(BASE + "indir.html")
    wait_parts(page, 4)
    page.wait_for_function("() => document.querySelector('#releaseDownloadCount').textContent.trim() === '42.000'")
    t.eq(len(reqs), 1, "API: ilk yüklemede 1 istek")

    # Cache: reload sonrası API isteği olmadan önbellekten
    page.reload()
    wait_parts(page, 4)
    page.wait_for_function("() => document.querySelector('#releaseDownloadCount').textContent.trim() === '42.000'")
    t.check("önbellekten" in page.locator("#releaseCountNote").inner_text().lower(),
            "API: reload sonrası önbellekten", page.locator("#releaseCountNote").inner_text())
    t.eq(len(reqs), 1, "API: cache geçerliyken yeni istek atılmadı")

    # Eski cache + 403 → son bilinen değer
    page.evaluate("""() => sessionStorage.setItem('dorukReleaseCount:v2.1',
        JSON.stringify({ts: Date.now() - 20*60*1000, total: 42000, tag: 'v2.1'}))""")
    page.unroute(API_GLOB)
    reqs2 = []
    page.route(API_GLOB, api_handler(reqs2, [], status=403))
    page.reload()
    wait_parts(page, 4)
    page.wait_for_function("() => document.querySelector('#releaseDownloadCount').textContent.trim() === '42.000'")
    note = page.locator("#releaseCountNote").inner_text()
    t.check("önbellekten" in note.lower() and "ulaşılamadı" in note.lower(),
            "API: eski cache + 403 → son bilinen değer önbellekten", note)
    t.eq(len(reqs2), 1, "API: eski cache sonrası istek denendi")

    # Cache yok + 404 → —, sayfa bozulmaz
    page.evaluate("() => sessionStorage.removeItem('dorukReleaseCount:v2.1')")
    page.unroute(API_GLOB)
    reqs3 = []
    page.route(API_GLOB, api_handler(reqs3, [], status=404))
    page.reload()
    wait_parts(page, 4)
    page.wait_for_function("() => document.querySelector('#releaseDownloadCount').textContent.trim() === '—'")
    t.eq(page.locator("#releaseDownloadCount").inner_text().strip(), "—", "API: cache yok + 404 → sayaç —")
    note404 = page.locator("#releaseCountNote").inner_text()
    t.check("ulaşılamadı" in note404.lower() or "yayınlanmamış" in note404.lower(),
            "API: 404 fallback notu açıklayıcı", note404)
    t.eq(page.locator("#partsBody a[data-download]").count(), 4,
         "API: 404'te parça tablosu bozulmadı (4 satır)")
    t.eq(page.locator("#shaValue").inner_text().strip(),
         json.loads((WEB / "data/download.json").read_text(encoding="utf-8"))["sha256"],
         "API: 404'te sha256 bozulmadı")
    t.check(not errs, "API: fallback senaryolarında pageerror yok", "; ".join(errs[:3]))
    ctx.close()


def test_indir_k2(browser, t):
    m = json.loads((WEB / "data/download.json").read_text(encoding="utf-8"))
    part1_url = m["parts"][0]["url"]
    part1_name = m["parts"][0]["name"]

    # 1) Modal adımları + odak + Esc + Vazgeç + 3. onayda navigasyon
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "indir.html")
    wait_parts(page, 4)
    trigger = page.locator(f'#partsBody a[data-part="{part1_name}"]')
    trigger.click()
    page.wait_for_selector("#confirmGate:not([hidden])")
    t.check(page.locator("#confirmGate").is_visible(), "K2: indirme tıklaması modalı açtı")
    t.eq(page.url.split("#")[0], BASE + "indir.html", "K2: modal açıkken navigasyon olmadı")
    t.eq(page.locator("#confirmGateStep").text_content().strip(), "Onay 1 / 3", "K2: adım 1 / 3")
    t.eq(page.locator("#confirmGateTitle").inner_text().strip(), "İndirmek istiyor musunuz?", "K2: adım 1 başlığı")
    t.eq(page.locator("#confirmGate [role=dialog]").get_attribute("aria-modal"), "true", "K2: aria-modal=true")
    t.check(page.evaluate("document.querySelector('#confirmGate .confirm-gate__dialog').contains(document.activeElement)"),
            "K2: açılışta odak diyalog içinde", page.evaluate("document.activeElement.id"))
    t.eq(page.evaluate("document.activeElement.id"), "confirmGateYes", "K2: odak Evet düğmesinde")
    for sel in ["header", "main", "footer"]:
        t.check(page.locator(sel).first.get_attribute("inert") is not None
                and page.locator(sel).first.get_attribute("aria-hidden") == "true",
                f"K2: arka plan {sel} inert+aria-hidden")
    inside = True
    for _ in range(4):
        page.keyboard.press("Tab")
        if not page.evaluate("document.querySelector('#confirmGate .confirm-gate__dialog').contains(document.activeElement)"):
            inside = False
    page.keyboard.press("Shift+Tab")
    if not page.evaluate("document.querySelector('#confirmGate .confirm-gate__dialog').contains(document.activeElement)"):
        inside = False
    t.check(inside, "K2: Tab/Shift+Tab odak tuzağı diyalog içinde kalıyor")

    page.keyboard.press("Escape")
    page.wait_for_function("() => document.querySelector('#confirmGate').hidden === true")
    t.check(page.locator("#confirmGate").is_hidden(), "K2: Esc modalı kapattı")
    t.eq(page.evaluate("document.activeElement.getAttribute('data-part')"), part1_name,
         "K2: Esc sonrası odak tetikleyiciye döndü")
    t.check(page.locator("header").first.get_attribute("inert") is None, "K2: Esc sonrası inert kalktı")

    trigger.click()
    page.wait_for_selector("#confirmGate:not([hidden])")
    page.locator("#confirmGate .confirm-gate__actions [data-gate-cancel]").click()
    page.wait_for_function("() => document.querySelector('#confirmGate').hidden === true")
    t.check(page.locator("#confirmGate").is_hidden(), "K2: Vazgeç modalı kapattı")
    t.eq(page.evaluate("document.activeElement.getAttribute('data-part')"), part1_name,
         "K2: Vazgeç sonrası odak tetikleyiciye döndü")

    trigger.click()
    page.wait_for_selector("#confirmGate:not([hidden])")
    page.locator("#confirmGateYes").click()
    t.eq(page.locator("#confirmGateStep").text_content().strip(), "Onay 2 / 3", "K2: onay 1 → adım 2")
    t.check(m["size_human"] in page.locator("#confirmGateTitle").inner_text(),
            "K2: adım 2 başlığı JSON size_human içeriyor", page.locator("#confirmGateTitle").inner_text())
    t.check("4 parçanın toplamı" in page.locator("#confirmGateDesc").inner_text(),
            "K2: adım 2 açıklaması 4 parça toplamı", page.locator("#confirmGateDesc").inner_text())
    t.eq(page.url.split("#")[0], BASE + "indir.html", "K2: 2. onayda hâlâ navigasyon yok")
    page.locator("#confirmGateYes").click()
    t.eq(page.locator("#confirmGateStep").text_content().strip(), "Onay 3 / 3", "K2: onay 2 → adım 3")
    t.eq(page.locator("#confirmGateTitle").inner_text().strip(), "Gerçekten mi?", "K2: adım 3 başlığı")
    t.eq(page.url.split("#")[0], BASE + "indir.html", "K2: 3. onaydan önce navigasyon yok")
    with page.expect_navigation():
        page.locator("#confirmGateYes").click()
    t.check(page.url == part1_url, "K2: 3. onaydan sonra gerçek indirme URL'sine gidildi",
            f"url={page.url}")
    t.check(not errs, "K2: modal akışında pageerror yok", "; ".join(errs[:3]))
    ctx.close()

    # 2) ?eglence=0 bypass
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE + "indir.html?eglence=0")
    wait_parts(page, 4)
    t.eq(page.evaluate("document.documentElement.getAttribute('data-eglence')"), "0",
         "K2 bypass: ?eglence=0 html[data-eglence=0]")
    t.eq(page.locator("[data-eglence-toggle]").get_attribute("aria-pressed"), "true",
         "K2 bypass: ?eglence=0 Sade mod düğmesi açık")
    with page.expect_navigation():
        page.locator(f'#partsBody a[data-part="{part1_name}"]').click()
    t.eq(page.url, part1_url, "K2 bypass: ?eglence=0 modalı atlayıp doğrudan indirmeye gitti")
    t.check(not page.locator("#confirmGate").is_visible(), "K2 bypass: ?eglence=0 modal görünmedi")
    ctx.close()

    # 3) localStorage bypass
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE + "indir.html")
    wait_parts(page, 4)
    page.evaluate("localStorage.setItem('dorukEglence', '0')")
    page.reload()
    wait_parts(page, 4)
    t.eq(page.evaluate("localStorage.getItem('dorukEglence')"), "0", "K2 bypass: localStorage dorukEglence=0")
    t.eq(page.evaluate("document.documentElement.getAttribute('data-eglence')"), "0",
         "K2 bypass: reload sonrası html[data-eglence=0]")
    with page.expect_navigation():
        page.locator(f'#partsBody a[data-part="{part1_name}"]').click()
    t.eq(page.url, part1_url, "K2 bypass: localStorage=0 modalı atlayıp indirmeye gitti")
    ctx.close()

    # 4) Sade mod düğmesi bypass + kalıcılık
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE + "indir.html")
    wait_parts(page, 4)
    toggle = page.locator("[data-eglence-toggle]")
    toggle.click()
    t.eq(toggle.get_attribute("aria-pressed"), "true", "Sade mod: düğme aria-pressed=true")
    t.check("açık" in toggle.inner_text(), "Sade mod: düğme metni açık", toggle.inner_text())
    t.eq(page.evaluate("localStorage.getItem('dorukEglence')"), "0", "Sade mod: localStorage=0")
    with page.expect_navigation():
        page.locator(f'#partsBody a[data-part="{part1_name}"]').click()
    t.eq(page.url, part1_url, "Sade mod: K2 kapısı atlandı, indirme çalışıyor")
    ctx.close()


# ---------------------------------------------------------------- eglence / K1

def test_eglence_balloon(browser, t):
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.clock.install(time=1_700_000)
    page.clock.pause_at(1_700_000)
    page.goto(BASE + "index.html")
    page.wait_for_function("() => window.DorukEglence && typeof window.DorukEglence.aktif === 'function'")
    t.check(page.evaluate("window.DorukEglence.aktif()"), "K1: eglence varsayılan aktif")
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: başlangıçta balon yok")
    before_focus = page.evaluate("document.activeElement && (document.activeElement.tagName + '#' + document.activeElement.id)")

    page.clock.run_for(24999)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: 24.999 sn'de henüz balon yok")
    page.clock.run_for(1)
    t.eq(page.locator("#doruk-eglence-balon").count(), 1, "K1: 25.000 sn'de balon göründü")
    balon = page.locator("#doruk-eglence-balon")
    t.eq(balon.inner_text().strip(), "ISO hazır! 6,74 GB, 4 parça 😉", "K1: balon metni birebir")
    t.eq(balon.get_attribute("role"), "status", "K1: balon role=status")
    t.eq(balon.get_attribute("aria-live"), "polite", "K1: balon aria-live=polite")
    t.eq(balon.locator("button, a, [role=button]").count(), 0, "K1: balonda kapatma düğmesi yok")
    t.eq(page.evaluate("getComputedStyle(document.querySelector('#doruk-eglence-balon')).pointerEvents"),
         "none", "K1: balon pointer-events:none (altındaki tıklamaları engellemez)")
    t.eq(page.evaluate("getComputedStyle(document.querySelector('#doruk-eglence-balon')).animationName"),
         "none", "K1: reduced-motion'da balon animasyonu kapalı")
    after_focus = page.evaluate("document.activeElement && (document.activeElement.tagName + '#' + document.activeElement.id)")
    t.eq(after_focus, before_focus, "K1: balon odağı çalmıyor")

    page.clock.run_for(4999)
    t.eq(page.locator("#doruk-eglence-balon").count(), 1, "K1: 4.999 sn'de balon hâlâ görünür")
    page.clock.run_for(1)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: 5 sn sonunda balon kaldırıldı")
    page.clock.run_for(19999)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: 49.999 sn'de balon yok")
    page.clock.run_for(1)
    t.eq(page.locator("#doruk-eglence-balon").count(), 1, "K1: 50.000 sn'de ikinci balon")
    page.clock.run_for(5000)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: ikinci balon 5 sn sonra kalktı")

    # Sade mod: düğme ile kapat → 30 sn boyunca balon yok, kalıcı
    page.locator("[data-eglence-toggle]").click()
    t.eq(page.evaluate("document.documentElement.getAttribute('data-eglence')"), "0",
         "K1: Sade mod html[data-eglence=0]")
    t.eq(page.evaluate("localStorage.getItem('dorukEglence')"), "0", "K1: Sade mod localStorage=0")
    st = page.evaluate("window.DorukEglence.durum()")
    t.check(st.get("aktif") is False and st.get("sikiciMod") is True, "K1: durum() Sade mod", repr(st))
    page.clock.run_for(30000)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: Sade modda 30 sn boyunca balon yok")
    t.check(not errs, "K1: pageerror yok", "; ".join(errs[:3]))
    ctx.close()

    # localStorage=0 ile yeni sayfa (reload) → sessiz
    ctx = new_context(browser)
    page = ctx.new_page()
    page.add_init_script("try { localStorage.setItem('dorukEglence','0'); } catch(e){}")
    page.clock.install(time=1_700_000)
    page.clock.pause_at(1_700_000)
    page.goto(BASE + "index.html")
    page.wait_for_function("() => window.DorukEglence")
    page.clock.run_for(30000)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: localStorage=0 yüklemede balon yok")
    t.eq(page.evaluate("document.documentElement.getAttribute('data-eglence')"), "0",
         "K1: localStorage=0 html[data-eglence=0]")
    t.check(page.evaluate("window.DorukEglence.aktif()") is False, "K1: localStorage=0 aktif() false")
    ctx.close()

    # ?eglence=0 → sessiz + balon zamanlayıcısı yok
    ctx = new_context(browser)
    page = ctx.new_page()
    page.clock.install(time=1_700_000)
    page.clock.pause_at(1_700_000)
    page.goto(BASE + "index.html?eglence=0")
    page.wait_for_function("() => window.DorukEglence")
    page.clock.run_for(30000)
    t.eq(page.locator("#doruk-eglence-balon").count(), 0, "K1: ?eglence=0 balon yok")
    t.eq(page.evaluate("document.documentElement.getAttribute('data-eglence')"), "0",
         "K1: ?eglence=0 html[data-eglence=0]")
    t.eq(page.locator("[data-eglence-toggle]").get_attribute("aria-pressed"), "true",
         "K1: ?eglence=0 düğme açık")
    ctx.close()

    # eglence.js diğer sayfalarda da yüklü
    ctx = new_context(browser)
    page = ctx.new_page()
    for p in ["indir.html", "wiki.html"]:
        page.goto(BASE + p)
        page.wait_for_function("() => window.DorukEglence && typeof window.DorukEglence.aktif === 'function'")
        t.check(page.evaluate("window.DorukEglence.aktif()") is True, f"K1: {p} eglence.js yüklü ve aktif")
    ctx.close()


# ---------------------------------------------------------------- K3 galeri

def test_gallery_real(browser, t):
    expected_files = []
    for f, fb in [("01-boot.png", None), ("02-gdm.png", None), ("03-firstboot.png", "01-desktop.png"),
                  ("04-desktop.png", None), ("05-magaza.png", None), ("06-terminal.png", None),
                  ("07-doruk-info.png", None)]:
        if (WEB / "screenshots" / f).is_file() or (fb and (WEB / "screenshots" / fb).is_file()):
            expected_files.append(f)
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "index.html?eglence=0")
    page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length > 0")
    cards = page.eval_on_selector_all("#gallery .shot", "els => els.map(e => e.dataset.file)")
    t.eq(cards, expected_files, "K3 gerçek: mevcut ekran görüntüleri 01→07 sırasında")
    loaded = page.evaluate("""() => Array.from(document.querySelectorAll('#gallery .shot img')).map(i => ({
        src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, alt: i.getAttribute('alt')}))""")
    t.check(all(x["ok"] for x in loaded), "K3 gerçek: tüm galeri görselleri yüklendi (naturalWidth>0)",
            repr([x for x in loaded if not x["ok"]]))
    t.check(all(x["alt"] and x["alt"].strip() for x in loaded), "K3 gerçek: galeri img alt dolu")
    note = page.locator("#galleryNote").inner_text()
    t.check(f"{len(expected_files)} / 7" in note, "K3 gerçek: galeri notu n/7", note)
    t.check(not errs, "K3 gerçek: pageerror yok", "; ".join(errs[:3]))
    ctx.close()


def install_png_routes(page):
    def handler(route):
        if route.request.method.upper() == "HEAD":
            route.fulfill(status=200, headers={"content-type": "image/png"}, body=b"")
        else:
            route.fulfill(status=200, headers={"content-type": "image/png"}, body=PNG_1X1)
    page.route("**/screenshots/*.png", handler)


def test_gallery_simulated(browser, t):
    # 1) Sade mod: 01→07 sabit + lightbox eşleşmesi + klavye
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    install_png_routes(page)
    page.goto(BASE + "index.html?eglence=0")
    page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length === 7")
    cards = page.eval_on_selector_all("#gallery .shot", """els => els.map(e => ({
        file: e.dataset.file, title: e.dataset.title, desc: e.dataset.desc, full: e.dataset.full,
        tag: e.tagName, label: e.getAttribute('aria-label'),
        imgSrc: e.querySelector('img')?.getAttribute('src'),
        imgAlt: e.querySelector('img')?.getAttribute('alt')}))""")
    t.eq([c["file"] for c in cards], [s[0] for s in SHOTS], "K3 simüle: Sade modda sıra 01→07")
    bad = []
    for c in cards:
        title, desc = SHOT_MAP[c["file"]]
        if (c["title"] != title or c["desc"] != desc or c["full"] != "screenshots/" + c["file"]
                or c["imgSrc"] != c["full"] or title not in (c["imgAlt"] or "")
                or title not in (c["label"] or "") or c["tag"] != "BUTTON"):
            bad.append(c["file"])
    t.check(not bad, "K3 simüle: kart metadata (title/desc/full/alt/label) eşleşiyor", repr(bad))
    page.locator("#gallery .shot").first.click()
    page.wait_for_selector("#lightbox[open]")
    t.eq(page.locator("#lightbox .lightbox__title").inner_text().strip(), "1 / 7 · Önyükleme menüsü",
         "K3 simüle: lightbox ilk kart başlığı")
    t.eq(page.locator("#lightbox img").get_attribute("src"), "screenshots/01-boot.png",
         "K3 simüle: lightbox görseli ilk kart")
    t.check(bool(page.locator("#lightbox img").get_attribute("alt", timeout=1000)),
            "K3 simüle: lightbox img alt dolu")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(80)
    t.eq(page.locator("#lightbox .lightbox__title").inner_text().strip(), "2 / 7 · Giriş ekranı",
         "K3 simüle: lightbox ArrowRight sonraki kare")
    page.locator("#lightbox [data-close]").click()
    page.wait_for_function("() => !document.querySelector('#lightbox').open")
    t.check(not page.locator("#lightbox").evaluate("d => d.open"), "K3 simüle: lightbox kapandı")
    t.check(not errs, "K3 simüle sabit: pageerror yok", "; ".join(errs[:3]))
    ctx.close()

    # 2) Etkileşim aktif: Math.random=0 → karışık sıra, kart/lightbox eşleşmesi bozulmaz
    ctx = new_context(browser)
    page = ctx.new_page()
    page.add_init_script("Math.random = function () { return 0; };")
    install_png_routes(page)
    page.goto(BASE + "index.html")
    page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length === 7")
    shuffled = page.eval_on_selector_all("#gallery .shot", """els => els.map(e => ({
        file: e.dataset.file, title: e.dataset.title, desc: e.dataset.desc, full: e.dataset.full,
        imgSrc: e.querySelector('img')?.getAttribute('src')}))""")
    order = [c["file"] for c in shuffled]
    t.check(set(order) == set(SHOT_MAP.keys()), "K3 karışık: 7 kartın tamamı (permütasyon)", repr(order))
    t.check(order != [s[0] for s in SHOTS], "K3 karışık: sıra varsayılandan farklı (karıştırıldı)", repr(order))
    mism = []
    for c in shuffled:
        title, desc = SHOT_MAP[c["file"]]
        if c["title"] != title or c["desc"] != desc or c["full"] != "screenshots/" + c["file"] \
                or c["imgSrc"] != "screenshots/" + c["file"]:
            mism.append(c["file"])
    t.check(not mism, "K3 karışık: her kartın başlık/açıklama/görseli kendi dosyasıyla eşleşiyor", repr(mism))
    # 3. karta tıkla → lightbox aynı kartı göstermeli
    third = shuffled[2]
    page.locator("#gallery .shot").nth(2).click()
    page.wait_for_selector("#lightbox[open]")
    title_txt = page.locator("#lightbox .lightbox__title").inner_text().strip()
    t.check(title_txt == f"3 / 7 · {third['title']}",
            "K3 karışık: lightbox tıklanan kartın başlığını gösteriyor", f"{title_txt!r} vs {third['title']!r}")
    t.eq(page.locator("#lightbox .lightbox__desc").inner_text().strip(), third["desc"],
         "K3 karışık: lightbox açıklaması tıklanan kartla aynı")
    t.eq(page.locator("#lightbox img").get_attribute("src"), third["full"],
         "K3 karışık: lightbox görseli tıklanan kartla aynı")
    ctx.close()

    # 3) ?eglence=0 + Math.random=0 → sabit
    ctx = new_context(browser)
    page = ctx.new_page()
    page.add_init_script("Math.random = function () { return 0; };")
    install_png_routes(page)
    page.goto(BASE + "index.html?eglence=0")
    page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length === 7")
    order = page.eval_on_selector_all("#gallery .shot", "els => els.map(e => e.dataset.file)")
    t.eq(order, [s[0] for s in SHOTS], "K3: ?eglence=0 + random=0 → sabit 01→07")
    ctx.close()

    # 4) localStorage=0 + Math.random=0 → sabit
    ctx = new_context(browser)
    page = ctx.new_page()
    page.add_init_script("Math.random = function () { return 0; }; try { localStorage.setItem('dorukEglence','0'); } catch(e){}")
    install_png_routes(page)
    page.goto(BASE + "index.html")
    page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length === 7")
    order = page.eval_on_selector_all("#gallery .shot", "els => els.map(e => e.dataset.file)")
    t.eq(order, [s[0] for s in SHOTS], "K3: localStorage=0 + random=0 → sabit 01→07")
    ctx.close()


# ---------------------------------------------------------------- wiki

def test_wiki_entries_comments(browser, t):
    updates = json.loads((WEB / "data/updates.json").read_text(encoding="utf-8"))
    html = (WEB / "wiki.html").read_text(encoding="utf-8")
    cm = re.search(r"window\.DORUK_YORUMLAR\s*=\s*(\{.*?\n\});", html, re.S)
    seeds = json.loads(cm.group(1))
    vm = re.search(r"window\.DORUK_V21_KAYITLAR\s*=\s*(\[.*?\]);", html, re.S)
    v21 = json.loads(vm.group(1))
    v21_ids = [x["id"] for x in v21]
    expected_ids = v21_ids + [x["id"] for x in updates]

    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "wiki.html")
    page.wait_for_function("n => document.querySelectorAll('#entries .entry').length === n", arg=len(expected_ids))
    ids = page.eval_on_selector_all("#entries .entry", "els => els.map(e => e.dataset.id)")
    t.eq(ids, expected_ids, "wiki: tüm kayıtlar (2.1 gömülü + updates.json) render edildi")
    for wid in ["2-1", "yenilikler-2-1", "indirme-2-1", "deneyim-ozellikleri", "kurulum", "sss"]:
        t.check(wid in ids, f"wiki: kayıt mevcut: {wid}")
    t.check(page.locator("#wikiCount").inner_text().startswith(str(len(expected_ids))),
            "wiki: sayaç toplam kayıt", page.locator("#wikiCount").inner_text())

    # 75 yorum: rozetler + açılan her kayıtta liste
    badges = page.eval_on_selector_all("#entries .entry", """els => els.map(e => ({
        id: e.dataset.id,
        badge: e.querySelector('.tag--muted')?.textContent.trim(),
        open: e.classList.contains('is-open')}))""")
    exp_total = sum(len(v) for v in seeds.values())
    t.eq(exp_total, 75, "wiki: gömülü yorum toplamı 75")
    badge_bad = []
    for b in badges:
        n = len(seeds.get(b["id"], []))
        if b["badge"] != f"{n} yorum":
            badge_bad.append((b["id"], b["badge"], n))
    t.check(not badge_bad, "wiki: her kayıt rozeti doğru yorum sayısını gösteriyor", repr(badge_bad[:5]))
    rendered_counts = {}
    for wid in ids:
        entry = page.locator(f'#kayit-{wid}')
        if "is-open" not in (entry.get_attribute("class") or ""):
            entry.locator(".entry__head").click()
            page.wait_for_timeout(60)
        n = page.locator(f"#yorumlar-{wid} .lc-item").count()
        rendered_counts[wid] = n
    t.eq(sum(rendered_counts.values()), 75, "wiki: açılan tüm kayıtlarda toplam 75 yorum DOM'da")
    t.check(all(rendered_counts[k] == len(seeds.get(k, [])) for k in ids),
            "wiki: kayıt başına yorum sayıları eşleşiyor", repr(rendered_counts))

    # 2.1 kayıt içerikleri (açıldığında)
    def entry_content(wid):
        el = page.locator(f"#kayit-{wid} .prose")
        return el.inner_text()
    yen = entry_content("yenilikler-2-1")
    for tok in ["I1", "I16", "doruk-magaza-test", "doruk-usb-yaz"]:
        t.check(tok in yen, f"wiki: yenilikler-2-1 içeriği {tok}")
    ind = entry_content("indirme-2-1")
    for tok in ["part-01", "part-04", "v2.1", "SHA256SUMS.txt", "birlestir.sh"]:
        t.check(tok in ind, f"wiki: indirme-2-1 içeriği {tok}")
    kotu = entry_content("deneyim-ozellikleri")
    for tok in ["K1", "K2", "K3", "K4", "K5", "K6", "?eglence=0", "Sade mod"]:
        t.check(tok in kotu, f"wiki: deneyim-ozellikleri içeriği {tok}")

    # Eski yanlış değerler görünmemeli
    body = page.locator("body").inner_text()
    t.check("4f7f8407" not in body and "6.731.569.152" not in body and "6,73 GB" not in body,
            "wiki: görünür metinde eski yanlış hash/boyut yok")
    t.check(not errs, "wiki: pageerror yok", "; ".join(errs[:3]))
    ctx.close()


def test_wiki_filter_search_deeplink(browser, t):
    updates = json.loads((WEB / "data/updates.json").read_text(encoding="utf-8"))
    html = (WEB / "wiki.html").read_text(encoding="utf-8")
    vm = re.search(r"window\.DORUK_V21_KAYITLAR\s*=\s*(\[.*?\]);", html, re.S)
    v21 = json.loads(vm.group(1))
    items = v21 + updates

    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "wiki.html")
    page.wait_for_function("n => document.querySelectorAll('#entries .entry').length === n", arg=len(items))

    def visible_ids():
        return page.eval_on_selector_all("#entries .entry:not([hidden])", "els => els.map(e => e.dataset.id)")

    # Etiket filtresi
    page.locator('.chip[data-filter="2.1"]').click()
    exp21 = [it["id"] for it in items if "2.1" in (it.get("etiketler") or [])]
    t.eq(visible_ids(), exp21, "wiki filtre: 2.1 etiketi doğru kayıtları gösteriyor")
    t.eq(page.locator('.chip[data-filter="2.1"]').get_attribute("aria-pressed"), "true",
         "wiki filtre: seçili chip aria-pressed=true")
    t.check(page.evaluate("location.hash") == "#/etiket/2.1", "wiki filtre: URL hash #/etiket/2.1",
            page.evaluate("location.hash"))
    t.check(page.locator("#wikiCount").inner_text().startswith(str(len(exp21))), "wiki filtre: sayaç güncellendi",
            page.locator("#wikiCount").inner_text())
    page.locator('.chip[data-filter="sss"]').click()
    t.eq(visible_ids(), ["sss"], "wiki filtre: sss etiketi 1 kayıt")
    page.locator('.chip[data-filter=""]').click()
    t.eq(len(visible_ids()), len(items), "wiki filtre: Tümü tüm kayıtları geri getirdi")
    t.eq(page.locator('.chip[data-filter=""]').get_attribute("aria-pressed"), "true",
         "wiki filtre: Tümü chip aria-pressed=true")

    # `/` arama kısayolu
    page.locator("h1").click()
    page.keyboard.press("/")
    t.eq(page.evaluate("document.activeElement.id"), "wikiSearch", "wiki arama: '/' tuşu aramaya odaklıyor")
    page.keyboard.type("sha256")
    page.wait_for_timeout(260)
    visible = visible_ids()
    exp_hits = [it["id"] for it in items if "sha256" in page.locator(f'#kayit-{it["id"]}').get_attribute("data-search")]
    t.eq(visible, exp_hits, "wiki arama: 'sha256' sonuçları data-search ile tutarlı")
    t.check(len(visible) >= 1, "wiki arama: en az 1 sonuç", repr(visible))
    t.eq(page.locator("#wikiCount").inner_text(), f"{len(visible)} kayıt (toplam {len(items)})",
         "wiki arama: aria-live sonuç sayacı")
    # Escape temizle
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    t.eq(page.locator("#wikiSearch").input_value(), "", "wiki arama: Escape kutuyu temizledi")
    t.eq(len(visible_ids()), len(items), "wiki arama: Escape sonrası tüm kayıtlar")

    # Türkçe aksan katlama
    page.locator("#wikiSearch").fill("dogrulama")
    page.wait_for_timeout(240)
    visible_tr = visible_ids()
    exp_tr = [it["id"] for it in items
              if "dogrulama" in page.locator(f'#kayit-{it["id"]}').get_attribute("data-search")]
    t.check(len(exp_tr) >= 1, "wiki arama: 'dogrulama' veri setinde eşleşme var", repr(exp_tr))
    t.eq(visible_tr, exp_tr, "wiki arama: Türkçe aksan katlama (dogrulama→doğrulama)")

    # Sonuçsuz arama
    page.locator("#wikiSearch").fill("zzzz-yok-boyle-bir-sey")
    page.wait_for_timeout(240)
    t.eq(len(visible_ids()), 0, "wiki arama: sonuçsuz aramada 0 kayıt")
    t.check(page.locator("#entriesEmpty").is_visible(), "wiki arama: boş sonuç mesajı görünür")
    page.locator("#wikiSearch").fill("")
    page.wait_for_timeout(240)
    t.eq(len(visible_ids()), len(items), "wiki arama: kutu temizlenince kayıtlar geri geldi")

    # '/' input içindeyken yazılır (odak çalınmaz)
    page.locator("#wikiSearch").focus()
    page.keyboard.type("/")
    t.check("/" in page.locator("#wikiSearch").input_value(),
            "wiki arama: input içindeyken '/' karakteri yazılıyor", page.locator("#wikiSearch").input_value())
    page.locator("#wikiSearch").fill("")
    page.wait_for_timeout(200)

    # Deep-link: #/kayit/kurulum doğrudan açılış
    page.goto(BASE + "wiki.html#/kayit/kurulum")
    page.wait_for_function("() => document.querySelector('#kayit-kurulum.is-open') !== null")
    t.check(page.locator("#kayit-kurulum").get_attribute("class").find("is-open") >= 0,
            "wiki deep-link: #/kayit/kurulum açık")
    t.eq(page.locator("#kayit-kurulum .entry__head").get_attribute("aria-expanded"), "true",
         "wiki deep-link: aria-expanded=true")
    t.eq(page.locator("#yorumlar-kurulum .lc-item").count(), 11, "wiki deep-link: kurulum yorumları yüklendi")
    t.eq(page.evaluate("location.hash"), "#/kayit/kurulum", "wiki deep-link: hash korunuyor")

    # hashchange ile başka kayda geçiş
    page.evaluate("location.hash = '#/kayit/deneyim-ozellikleri'")
    page.wait_for_function("() => document.querySelector('#kayit-deneyim-ozellikleri.is-open') !== null")
    t.check(page.locator("#kayit-deneyim-ozellikleri").get_attribute("class").find("is-open") >= 0,
            "wiki deep-link: hashchange → deneyim-ozellikleri açıldı")
    t.check("is-open" not in (page.locator("#kayit-kurulum").get_attribute("class") or ""),
            "wiki deep-link: önceki kayıt kapandı")
    t.check("?eglence=0" in page.locator("#kayit-deneyim-ozellikleri .prose").inner_text(),
            "wiki deep-link: deneyim-ozellikleri içeriği görünür")

    # 2.1 yenilikler deep-link
    page.goto(BASE + "wiki.html#/kayit/yenilikler-2-1")
    page.wait_for_function("() => document.querySelector('#kayit-yenilikler-2-1.is-open') !== null")
    t.check(True, "wiki deep-link: #/kayit/yenilikler-2-1 açıldı")

    # sidebar link tıklama
    page.locator('#sideList a[data-target="sss"]').click()
    page.wait_for_function("() => document.querySelector('#kayit-sss.is-open') !== null")
    t.eq(page.evaluate("location.hash"), "#/kayit/sss", "wiki sidebar: tıklama hash'i güncelledi")
    t.check(not errs, "wiki filtre/arama/deep-link: pageerror yok", "; ".join(errs[:3]))
    ctx.close()

    # Etiket deep-link
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE + "wiki.html#/etiket/rehber")
    page.wait_for_function("n => document.querySelectorAll('#entries .entry').length === n", arg=len(items))
    page.wait_for_timeout(120)
    vis = page.eval_on_selector_all("#entries .entry:not([hidden])", "els => els.map(e => e.dataset.id)")
    exp_rehber = [it["id"] for it in items if "rehber" in (it.get("etiketler") or [])]
    t.eq(vis, exp_rehber, "wiki deep-link: #/etiket/rehber filtresini uyguluyor")
    ctx.close()


def test_wiki_comment_form(browser, t):
    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "wiki.html#/kayit/kurulum")
    page.wait_for_function("() => document.querySelector('#yorumlar-kurulum .lc-item') !== null")
    form = page.locator("#yorumlar-kurulum .lc-form")
    t.check(form.count() == 1, "wiki yorum: form mount edildi")

    # Label ilişkileri
    t.check(page.locator('label[for="lc-ad-kurulum"]').count() == 1, "wiki yorum: Adınız label for bağlı")
    t.check(page.locator('label[for="lc-yorum-kurulum"]').count() == 1, "wiki yorum: Yorumunuz label for bağlı")
    t.check(page.locator("#lc-ad-kurulum").get_attribute("aria-describedby") is not None,
            "wiki yorum: ad input aria-describedby var")
    t.check(page.locator("#lc-yorum-kurulum").get_attribute("aria-describedby") is not None,
            "wiki yorum: yorum textarea aria-describedby var")

    # Boş form doğrulama
    page.locator("#yorumlar-kurulum .lc-form button[type=submit]").click()
    t.check("Adınızı yazın" in page.locator("#lc-ad-err-kurulum").inner_text(),
            "wiki yorum: boş ad hatası", page.locator("#lc-ad-err-kurulum").inner_text())
    t.eq(page.locator("#lc-ad-kurulum").get_attribute("aria-invalid"), "true",
         "wiki yorum: boş adda aria-invalid=true")
    t.eq(page.locator("#lc-ad-err-kurulum").get_attribute("role"), "alert",
         "wiki yorum: hata role=alert")

    # Yasaklı kelime/link filtresi
    page.locator("#lc-ad-kurulum").fill("Test Kullanıcı")
    page.locator("#lc-yorum-kurulum").fill("admin olarak bunu yazıyorum")
    page.locator("#yorumlar-kurulum .lc-form button[type=submit]").click()
    t.check("kullanılamaz" in page.locator("#lc-yorum-err-kurulum").inner_text(),
            "wiki yorum: yasaklı kelime reddedildi", page.locator("#lc-yorum-err-kurulum").inner_text())
    t.eq(page.locator("#lc-yorum-kurulum").get_attribute("aria-invalid"), "true",
         "wiki yorum: yasaklı kelimede aria-invalid=true")
    page.locator("#lc-yorum-kurulum").fill("https://kotu.example reklam")
    page.locator("#yorumlar-kurulum .lc-form button[type=submit]").click()
    t.check("kullanılamaz" in page.locator("#lc-yorum-err-kurulum").inner_text(),
            "wiki yorum: link reddedildi", page.locator("#lc-yorum-err-kurulum").inner_text())
    t.eq(page.locator("#yorumlar-kurulum .lc-item").count(), 11, "wiki yorum: reddedilenler listeye eklenmedi")

    # Geçerli yorum + XSS kaçışı
    xss_text = "<img src=x onerror=\"window.__pwned=1\"> deneme"
    page.locator("#lc-yorum-kurulum").fill(xss_text)
    page.locator("#yorumlar-kurulum .lc-form button[type=submit]").click()
    page.wait_for_function("() => document.querySelectorAll('#yorumlar-kurulum .lc-item').length === 12")
    t.eq(page.locator("#yorumlar-kurulum .lc-item").count(), 12, "wiki yorum: geçerli yorum eklendi")
    t.eq(page.locator("#yorumlar-kurulum [data-comments-count]").text_content().strip(), "12 yorum",
         "wiki yorum: sayaç 12 yorum")
    t.check(page.evaluate("window.__pwned === undefined"), "wiki yorum: XSS çalışmadı")
    t.eq(page.locator("#yorumlar-kurulum .lc-list img").count(), 0, "wiki yorum: HTML enjekte edilmedi")
    first_text = page.locator("#yorumlar-kurulum .lc-item").first.inner_text()
    t.check("<img" in first_text, "wiki yorum: XSS metni düz metin olarak gösterildi", first_text[:80])
    local = page.evaluate("JSON.parse(localStorage.getItem('doruk-yorum-v1:kurulum') || '[]')")
    t.check(len(local) == 1 and local[0]["ad"] == "Test Kullanıcı", "wiki yorum: localStorage'a kaydedildi", repr(local)[:160])

    # Kalıcılık: reload sonrası yorum duruyor
    page.reload()
    page.wait_for_function("() => document.querySelector('#yorumlar-kurulum .lc-item') !== null")
    t.eq(page.locator("#yorumlar-kurulum .lc-item").count(), 12, "wiki yorum: reload sonrası yorum kalıcı")
    t.check("Test Kullanıcı" in page.locator("#yorumlar-kurulum .lc-item").first.inner_text(),
            "wiki yorum: reload sonrası yazar adı görünür")

    # Oy verme
    vote = page.locator("#yorumlar-kurulum .lc-item").first.locator(".vote")
    before = vote.inner_text()
    vote.click()
    t.eq(vote.get_attribute("aria-pressed"), "true", "wiki yorum: faydalı oyu aria-pressed=true")
    t.check(vote.inner_text() != before, "wiki yorum: faydalı sayacı arttı", f"{before} -> {vote.inner_text()}")

    # Yerel yorum silme
    page.locator("#yorumlar-kurulum .lc-item").first.locator(".lc-del").click()
    page.wait_for_function("() => document.querySelectorAll('#yorumlar-kurulum .lc-item').length === 11")
    t.eq(page.locator("#yorumlar-kurulum .lc-item").count(), 11, "wiki yorum: yerel yorum silindi")
    t.check(not errs, "wiki yorum formu: pageerror yok", "; ".join(errs[:3]))
    ctx.close()


# ---------------------------------------------------------------- a11y / overflow / reduced-motion / 404

def overflow_probe(page):
    return page.evaluate("""() => {
        const de = document.documentElement, body = document.body;
        const vw = window.innerWidth;
        const offenders = [];
        if (de.scrollWidth > vw + 1 || body.scrollWidth > vw + 1) {
            for (const el of document.querySelectorAll('body *')) {
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
                const r = el.getBoundingClientRect();
                if (r.width > 0 && r.height > 0 && (r.right > vw + 1 || r.left < -1)) {
                    offenders.push((el.tagName + '.' + String(el.className || '').split(' ').slice(0,2).join('.')).slice(0, 60)
                        + ' l=' + Math.round(r.left) + ' r=' + Math.round(r.right));
                }
            }
        }
        return {doc: de.scrollWidth, body: body.scrollWidth, iw: vw, offenders: offenders.slice(0, 6)};
    }""")


def test_a11y_and_overflow(browser, t):
    # 1) Yatay taşma: 360/390/430 tüm sayfalar
    pages = ["index.html", "indir.html", "wiki.html", "404.html"]
    for w, h in [(360, 800), (390, 844), (430, 932)]:
        ctx = new_context(browser, viewport={"width": w, "height": h})
        for rel in pages:
            page = ctx.new_page()
            page.goto(BASE + rel)
            if rel == "indir.html":
                wait_parts(page, 4)
            elif rel == "wiki.html":
                page.wait_for_function("() => document.querySelectorAll('#entries .entry').length >= 10")
            elif rel == "index.html":
                page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length > 0")
            page.wait_for_timeout(80)
            res = overflow_probe(page)
            t.check(res["doc"] <= w + 1 and res["body"] <= w + 1,
                    f"taşma {w}px {rel}: yatay taşma yok",
                    f"doc={res['doc']} body={res['body']} offenders={res['offenders']}")
            if rel == "wiki.html" and w == 360:
                page.locator("#kayit-yenilikler-2-1 .entry__head").click()
                page.wait_for_timeout(150)
                res2 = overflow_probe(page)
                t.check(res2["doc"] <= w + 1, "taşma 360px wiki açık kayıt + yorum formu",
                        f"doc={res2['doc']} offenders={res2['offenders']}")
            if rel == "indir.html" and w == 390:
                page.locator("#partsBody a[data-download]").first.click()
                page.wait_for_selector("#confirmGate:not([hidden])")
                box = page.locator("#confirmGate .confirm-gate__dialog").bounding_box()
                t.check(bool(box) and box["x"] >= -0.5 and box["x"] + box["width"] <= w + 0.5
                        and box["y"] >= -0.5,
                        "taşma 390px indir: K2 diyalog viewport içinde", repr(box))
                t.check(overflow_probe(page)["doc"] <= w + 1, "taşma 390px indir: modal açıkken taşma yok")
                page.keyboard.press("Escape")
            if rel == "index.html" and w == 360:
                page.locator(".nav-toggle").click()
                page.wait_for_timeout(100)
                t.check(page.locator("#navLinks").evaluate("e => e.classList.contains('is-open')"),
                        "mobil 360px index: menü açıldı")
                res3 = overflow_probe(page)
                t.check(res3["doc"] <= w + 1, "mobil 360px index: menü açıkken yatay taşma yok",
                        f"doc={res3['doc']} offenders={res3['offenders']}")
                page.keyboard.press("Escape")
                t.check(not page.locator("#navLinks").evaluate("e => e.classList.contains('is-open')"),
                        "mobil 360px index: Esc menüyü kapattı")
            page.close()
        ctx.close()

    # 2) Yapı/aria/label/img/heading checks (masaüstü, JS sonrası)
    ctx = new_context(browser)
    for rel in pages:
        page = ctx.new_page()
        errs = track_errors(page)
        page.goto(BASE + rel)
        if rel == "indir.html":
            wait_parts(page, 4)
        elif rel == "wiki.html":
            page.wait_for_function("() => document.querySelectorAll('#entries .entry').length >= 10")
            page.locator("#kayit-kurulum .entry__head").click()
            page.wait_for_function("() => document.querySelector('#yorumlar-kurulum .lc-form') !== null")
        elif rel == "index.html":
            page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length > 0")
        page.wait_for_timeout(80)

        t.eq(page.locator("h1").count(), 1, f"a11y {rel}: tam 1 h1")
        t.check(bool(page.locator("h1").first.inner_text().strip()), f"a11y {rel}: h1 metni dolu")
        t.eq(page.evaluate("document.documentElement.lang"), "tr", f"a11y {rel}: lang=tr")

        # Başlık seviyesi atlaması
        jumps = page.evaluate("""() => {
            const hs = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
                .filter(h => h.offsetWidth > 0 || h.offsetHeight > 0 || h.getClientRects().length);
            const out = []; let prev = null;
            for (const h of hs) {
                const lv = Number(h.tagName[1]);
                if (prev !== null && lv > prev + 1) out.push('h' + prev + '->h' + lv);
                prev = lv;
            }
            return out;
        }""")
        t.check(not jumps, f"a11y {rel}: başlık seviyesi atlaması yok", ", ".join(jumps))

        # img alt + yüklenmiş görseller
        imgs = page.eval_on_selector_all("img", """els => els.map(i => ({
            alt: i.getAttribute('alt'), src: i.getAttribute('src'),
            ok: i.complete ? i.naturalWidth > 0 : null}))""")
        t.check(all(i["alt"] is not None for i in imgs), f"a11y {rel}: tüm img'lerde alt var")
        broken = [i["src"] for i in imgs if i["src"] and i["ok"] is False]
        t.check(not broken, f"a11y {rel}: kırık görsel yok", repr(broken))

        # Form label (dinamik wiki yorum formu dahil)
        unlabeled = page.evaluate("""() => {
            const out = [];
            for (const c of document.querySelectorAll('input,textarea,select')) {
                const typ = (c.type || '').toLowerCase();
                if (['hidden','submit','button','reset'].includes(typ)) continue;
                if (c.offsetParent === null && getComputedStyle(c).position !== 'fixed') continue;
                let ok = !!(c.getAttribute('aria-label') || c.getAttribute('aria-labelledby'));
                if (!ok && c.id && document.querySelector('label[for="' + CSS.escape(c.id) + '"]')) ok = true;
                if (!ok && c.closest('label')) ok = true;
                if (!ok) out.push(c.tagName + '#' + (c.id || '') + '[' + (c.name || '') + ']');
            }
            return out;
        }""")
        t.check(not unlabeled, f"a11y {rel}: tüm form kontrolleri etiketli", ", ".join(unlabeled))

        # aria referansları
        bad_aria = page.evaluate("""() => {
            const out = [];
            for (const el of document.querySelectorAll('*')) {
                for (const a of ['aria-labelledby','aria-describedby','aria-controls','aria-owns']) {
                    const v = el.getAttribute(a);
                    if (!v) continue;
                    for (const id of v.split(/\\s+/)) {
                        if (id && !document.getElementById(id)) out.push(el.tagName + ' ' + a + '=' + id);
                    }
                }
            }
            return out;
        }""")
        t.check(not bad_aria, f"a11y {rel}: aria-* referansları geçerli id", ", ".join(bad_aria[:6]))

        # id tekilliği (dinamik DOM)
        dups = page.evaluate("""() => {
            const seen = {}, dup = [];
            for (const el of document.querySelectorAll('[id]')) {
                if (seen[el.id]) dup.push(el.id); else seen[el.id] = 1;
            }
            return dup.slice(0, 8);
        }""")
        t.check(not dups, f"a11y {rel}: dinamik DOM'da id tekilliği", ", ".join(dups))

        # Link/buton adları
        unnamed = page.evaluate("""() => {
            const out = [];
            for (const el of document.querySelectorAll('a,button')) {
                if (el.closest('[hidden]')) continue;
                const r = el.getBoundingClientRect();
                if (r.width === 0 && r.height === 0) continue;
                const name = (el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('title') || '').trim();
                if (!name) out.push(el.tagName + '#' + (el.id || '') + '.' + String(el.className || '').slice(0, 30));
            }
            return out.slice(0, 6);
        }""")
        t.check(not unnamed, f"a11y {rel}: tüm görünür link/butonların adı var", ", ".join(unnamed))

        # Skip-link hedefi ve landmarklar
        t.check(page.locator("main").count() == 1, f"a11y {rel}: tek main landmark")
        t.check(page.locator("header").count() >= 1 and page.locator("footer").count() >= 1,
                f"a11y {rel}: header + footer landmark")
        t.check(not errs, f"a11y {rel}: pageerror yok", "; ".join(errs[:3]))
        page.close()

    # Odak görünürlüğü (skip-link / ilk odaklanabilir) — bilgi amaçlı
    page = ctx.new_page()
    page.goto(BASE + "indir.html")
    wait_parts(page, 4)
    page.keyboard.press("Tab")
    focus_info = page.evaluate("""() => {
        const el = document.activeElement, cs = getComputedStyle(el);
        return {tag: el.tagName, cls: el.className, outline: cs.outlineStyle + ' ' + cs.outlineWidth,
                shadow: cs.boxShadow !== 'none'};
    }""")
    if focus_info["outline"].startswith("none") and not focus_info["shadow"]:
        t.warn("odak görünürlüğü: Tab sonrası ilk odak öğesinde outline/box-shadow yok", repr(focus_info))
    else:
        t.check(True, "odak görünürlüğü: Tab sonrası odak halkası/gölgesi var")
    ctx.close()


def test_reduced_motion(browser, t):
    # reduced motion: splash yok, ember yok, reveal görünür
    ctx = new_context(browser, reduced_motion="reduce")
    page = ctx.new_page()
    page.goto(BASE + "index.html")
    page.wait_for_function("() => document.querySelectorAll('#gallery .shot').length > 0")
    t.check(page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"),
            "reduced-motion: ortam medya sorgusu eşleşiyor")
    t.check(not page.evaluate("document.documentElement.classList.contains('is-splashing')"),
            "reduced-motion: html.is-splashing eklenmiyor")
    t.eq(page.evaluate("getComputedStyle(document.querySelector('#splash')).display"), "none",
         "reduced-motion: splash display:none")
    t.eq(page.locator(".ember").count(), 0, "reduced-motion: ember parçacığı oluşturulmadı")
    op = page.evaluate("getComputedStyle(document.querySelector('#ozellikler [data-reveal]') || document.querySelector('[data-reveal]')).opacity")
    t.check(float(op) > 0.9, "reduced-motion: [data-reveal] içeriği görünür (opacity)", op)
    t.eq(page.evaluate("getComputedStyle(document.documentElement).scrollBehavior"), "auto",
         "reduced-motion: scroll-behavior auto")
    # CSS kaynağında prefers-reduced-motion
    for css in ["assets/css/style.css", "assets/css/download.css", "assets/css/eglence.css"]:
        txt = (WEB / css).read_text(encoding="utf-8")
        t.check("prefers-reduced-motion" in txt, f"reduced-motion: {css} medya sorgusu içeriyor")
    ctx.close()

    # normal motion + CDN yok (gsap yüklenemez): splash statik fallback ile kalkar, main inert kalmaz
    ctx = new_context(browser, reduced_motion="no-preference")
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "index.html")
    t.check(not page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"),
            "normal-motion: reduced-motion eşleşmiyor")
    page.wait_for_function("() => window.__dorukSplashDone === true", timeout=5000)
    t.check(page.evaluate("window.__dorukSplashDone === true"), "normal-motion: splash tamamlandı (gsap yok, fallback)")
    page.wait_for_timeout(700)
    t.check(page.locator("#splash").get_attribute("aria-hidden") == "true"
            or page.locator("#splash").is_hidden(),
            "normal-motion: splash aria-hidden/gizli")
    t.check(page.locator("#main").get_attribute("inert") is None, "normal-motion: splash sonrası main inert değil")
    t.check(not errs, "normal-motion: pageerror yok", "; ".join(errs[:3]))
    ctx.close()

    # Skip düğmesi ile splash atlama
    ctx = new_context(browser, reduced_motion="no-preference")
    page = ctx.new_page()
    page.goto(BASE + "index.html")
    if page.locator("#splashSkip").is_visible():
        page.locator("#splashSkip").click()
        page.wait_for_function("() => window.__dorukSplashDone === true", timeout=3000)
        t.check(True, "normal-motion: #splashSkip splash'ı atladı")
    else:
        t.warn("normal-motion: splash skip düğmesi anında görünür değildi (static fallback)")
    ctx.close()


def test_404(browser, t):
    # HTTP sunucusu bilinmeyen yolda 404 döndürür
    url = BASE + "olmayan-sayfa-d22-test/"
    try:
        urllib.request.urlopen(url, timeout=5)
        t.check(False, "404: bilinmeyen yol HTTP 404 döndürüyor")
    except urllib.error.HTTPError as e:
        t.eq(e.code, 404, "404: bilinmeyen yol HTTP 404 döndürüyor")
    except Exception as e:
        t.check(False, "404: bilinmeyen yol isteği", str(e))

    ctx = new_context(browser)
    page = ctx.new_page()
    errs = track_errors(page)
    page.goto(BASE + "404.html")
    t.check("404" in page.inner_text("body"), "404: sayfa içeriğinde 404 ifadesi")
    t.eq(page.locator("h1").count(), 1, "404: tek h1")
    links = page.eval_on_selector_all("main a, header a, footer a", "els => els.map(e => e.getAttribute('href'))")
    t.check("index.html" in links and "indir.html" in links and "wiki.html" in links,
            "404: ana sayfa/wiki/indir bağlantıları var", repr(links))
    bad = []
    for href in links:
        if href and not href.startswith(("http", "#", "mailto:")):
            try:
                with urllib.request.urlopen(BASE + href, timeout=5) as r:
                    if r.status != 200:
                        bad.append((href, r.status))
            except Exception as e:
                bad.append((href, str(e)))
    t.check(not bad, "404: tüm yerel bağlantıları 200 dönüyor", repr(bad))
    t.check(not errs, "404: pageerror yok", "; ".join(errs[:3]))
    ctx.close()


GROUPS = [
    ("indir.html render + 3 adım + JSON + kopyala + sayaç", test_indir_render),
    ("indir.html JSON'dan üretim kanıtı (sahte manifest)", test_indir_json_driven),
    ("indir.html GitHub API cache/fallback", test_indir_api_cache_fallback),
    ("indir.html K2 3'lü modal + odak + Esc + bypass", test_indir_k2),
    ("K1 eglence balonu 25s/5s + Sade mod", test_eglence_balloon),
    ("K3 galeri gerçek dosyalar", test_gallery_real),
    ("K3 galeri 7 kart + karışım + lightbox", test_gallery_simulated),
    ("wiki 2.1 kayıtları + 75 yorum", test_wiki_entries_comments),
    ("wiki filtre + '/' arama + deep-link", test_wiki_filter_search_deeplink),
    ("wiki yorum formu doğrulama/filtre/XSS/kalıcılık", test_wiki_comment_form),
    ("a11y + 360/390/430 px taşma", test_a11y_and_overflow),
    ("prefers-reduced-motion", test_reduced_motion),
    ("404", test_404),
]


def main():
    print(f"WEB_DIR = {WEB}")
    print(f"BASE_URL = {BASE}")
    t = T("BROWSER")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
        print(f"Chromium = {browser.version}")
        for name, fn in GROUPS:
            print(f"\n== {name} ==")
            t0 = time.time()
            try:
                fn(browser, t)
            except Exception as e:
                t.check(False, f"{name} — grup istisnası", f"{type(e).__name__}: {str(e).splitlines()[0][:300]}")
            print(f"-- {name}: {time.time() - t0:.1f}s")
        browser.close()
    ok = t.summary()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
