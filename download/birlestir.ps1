<#
.SYNOPSIS
    Doruk OS parçalı ISO birleştirme ve doğrulama betiği (Windows PowerShell).

.DESCRIPTION
    Parçaları sırayla birleştirir, SHA256SUMS.txt varsa parçaların sha256
    değerlerini Get-FileHash (gerekirse certutil) ile doğrular, birleşik
    ISO'nun bayt sayısını ve sha256 değerini doğrular. Hata durumunda
    yarım/bozuk çıktı bırakmaz ve sıfır dışı çıkış kodu verir.

.PARAMETER Dir
    Parçaların bulunduğu ve ISO'nun yazılacağı dizin.

.PARAMETER Prefix
    Parça/çıktı öneki (örn. C:\indirilenler\doruk-os-2.0-amd64.iso).

.PARAMETER Json
    download.json / release.json manifesti. Varsayılan: betiğin yanındaki
    download.json, release.json veya ..\data\download.json.

.PARAMETER Path
    Dizin veya önek yolu (konumsal argüman).

.PARAMETER Help
    Bu yardımı gösterir.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\birlestir.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 -Dir C:\indirilenler

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 -Prefix C:\veri\doruk-os-2.0-amd64.iso

.NOTES
    Çıkış kodları: 0 başarılı, 1 doğrulama/birleştirme hatası, 2 kullanım hatası.
    Disk alanı: parçalar (~6,74 GB) + birleşik ISO (~6,74 GB) için yaklaşık
    13,5 GB boş alan önerilir; en az birleşik ISO boyutu kadar boş alan şarttır.
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [Alias('Path')]
    [string]$InputPath,

    [Alias('C')]
    [string]$Dir,

    [Alias('p')]
    [string]$Prefix,

    [Alias('j')]
    [string]$Json,

    [Alias('h', '?')]
    [switch]$Help
)

# PowerShell 5.1'de Türkçe karakterlerin doğru görünmesi için UTF-8 çıktı
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$ErrorActionPreference = 'Stop'

$DefaultFile = 'doruk-os-2.0-amd64.iso'
$DefaultSha  = '54bd226ebf9be34a8bb78bdf4668eaefccfa71c586eb51a6da7c8d1bb39701b4'
$DefaultSize = [int64]6738149376

function Write-Say([string]$Message) { Write-Host $Message }

function Fail([string]$Message, [int]$Code = 1) {
    [Console]::Error.WriteLine("HATA: $Message")
    exit $Code
}

function Show-Usage {
    @'
Doruk OS parçalı ISO birleştirme betiği (Windows / PowerShell)

KULLANIM
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 [SEÇENEKLER] [DIZIN | ONEK]

SEÇENEKLER
  -Dir DIZIN         Parçaların bulunduğu ve ISO'nun yazılacağı dizin
  -Prefix ONEK       Parça/çıktı öneki (örn. C:\veri\doruk-os-2.0-amd64.iso)
  -Json DOSYA        download.json / release.json manifesti
                     (varsayılan: betiğin yanındaki download.json,
                      release.json veya ..\data\download.json)
  -Help              Bu yardımı gösterir

ARGÜMAN
  DIZIN              Parçaların bulunduğu klasör (varsayılan: betiğin klasörü)
  ONEK               Dizin yerine tam önek yolu da verilebilir

YAPILANLAR
  1. Parça listesini manifestten (yoksa 4 varsayılan parçadan) alır.
  2. Her parçanın varlığını ve bayt boyutunu kontrol eder.
  3. SHA256SUMS.txt varsa parça özetlerini Get-FileHash/certutil ile doğrular.
  4. Parçaları sırayla akış kopyasıyla (copy /b eşdeğeri) geçici dosyaya birleştirir.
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
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 -Dir C:\indirilenler
  powershell -ExecutionPolicy Bypass -File .\birlestir.ps1 -Prefix C:\veri\doruk-os-2.0-amd64.iso

Linux / macOS için: bash birlestir.sh
'@ | Write-Host
}

if ($Help) {
    Show-Usage
    exit 0
}

# ---------- argüman kontrolleri ----------
if (-not [string]::IsNullOrEmpty($InputPath)) {
    if (-not [string]::IsNullOrEmpty($Dir) -or -not [string]::IsNullOrEmpty($Prefix)) {
        Fail 'konumsal argüman -Dir/-Prefix ile birlikte kullanılamaz' 2
    }
    if (Test-Path -LiteralPath $InputPath -PathType Container) {
        $Dir = $InputPath
    } else {
        $Prefix = $InputPath
    }
}
if (-not [string]::IsNullOrEmpty($Dir) -and -not [string]::IsNullOrEmpty($Prefix)) {
    Fail '-Dir ve -Prefix birlikte kullanılamaz' 2
}

# ---------- betik klasörü ----------
$ScriptDir = $PSScriptRoot
if ([string]::IsNullOrEmpty($ScriptDir)) {
    $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}

# ---------- sha256 / boyut yardımcıları ----------
function Get-Sha256Hex([string]$Path) {
    try {
        $h = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
        if ($h -and $h.Length -eq 64) { return $h.ToLowerInvariant() }
    } catch {
        # Get-FileHash yoksa/başarısızsa certutil dene
    }
    $certutil = Get-Command certutil.exe -ErrorAction SilentlyContinue
    if (-not $certutil) { $certutil = Get-Command certutil -ErrorAction SilentlyContinue }
    if (-not $certutil) { throw "sha256 aracı bulunamadı (Get-FileHash veya certutil gerekli)" }
    $out = & $certutil.Source -hashfile $Path SHA256 2>$null
    if ($LASTEXITCODE -ne 0) { throw "certutil başarısız: $Path" }
    $joined = ($out | Out-String)
    $m = [regex]::Match($joined, '[0-9a-fA-F]{64}')
    if (-not $m.Success) { throw "certutil çıktısından sha256 okunamadı: $Path" }
    return $m.Value.ToLowerInvariant()
}

function Get-FileSizeBytes([string]$Path) {
    return [int64](Get-Item -LiteralPath $Path).Length
}

# ---------- manifest yükleme ----------
$JsonPath = $null
if (-not [string]::IsNullOrEmpty($Json)) {
    if (-not (Test-Path -LiteralPath $Json -PathType Leaf)) {
        Fail "manifest bulunamadı: $Json" 1
    }
    $JsonPath = (Resolve-Path -LiteralPath $Json).Path
} else {
    $candidates = @(
        (Join-Path $ScriptDir 'download.json'),
        (Join-Path $ScriptDir 'release.json'),
        (Join-Path (Join-Path $ScriptDir '..') 'data\download.json'),
        (Join-Path (Get-Location).Path 'download.json')
    )
    foreach ($cand in $candidates) {
        if (Test-Path -LiteralPath $cand -PathType Leaf) {
            $JsonPath = (Resolve-Path -LiteralPath $cand).Path
            break
        }
    }
}

$Version = ''
$File = $DefaultFile
$ExpectedSha = $DefaultSha
$SizeBytes = $DefaultSize
$PartNames = New-Object System.Collections.ArrayList
$PartBytes = New-Object System.Collections.ArrayList
$PartShas = New-Object System.Collections.ArrayList

if ($JsonPath) {
    Write-Say "Manifest: $JsonPath"
    try {
        $raw = Get-Content -LiteralPath $JsonPath -Raw -Encoding UTF8
        $manifest = $raw | ConvertFrom-Json
    } catch {
        Fail "manifest okunamadı: $JsonPath ($($_.Exception.Message))" 1
    }
    if ($manifest.version) { $Version = [string]$manifest.version }
    if ($manifest.file) { $File = [string]$manifest.file }
    if ($manifest.size_bytes) { $SizeBytes = [int64]$manifest.size_bytes }
    if ($manifest.sha256) { $ExpectedSha = [string]$manifest.sha256 }
    if ($manifest.parts) {
        foreach ($p in @($manifest.parts)) {
            if ($null -eq $p -or [string]::IsNullOrEmpty([string]$p.name)) { continue }
            [void]$PartNames.Add([string]$p.name)
            if ($null -ne $p.bytes) { [void]$PartBytes.Add([int64]$p.bytes) }
            else { [void]$PartBytes.Add([int64]-1) }
            if ($null -ne $p.sha256 -and [string]$p.sha256 -ne '') {
                [void]$PartShas.Add(([string]$p.sha256).ToLowerInvariant())
            } else {
                [void]$PartShas.Add('')
            }
        }
    }
} else {
    Write-Say 'Manifest bulunamadı; yerleşik 2.0 değerleri kullanılıyor.'
}

if (-not ($ExpectedSha -match '^[0-9a-fA-F]{64}$')) {
    Fail "geçersiz beklenen sha256 değeri: $ExpectedSha" 1
}
$ExpectedSha = $ExpectedSha.ToLowerInvariant()
if ($SizeBytes -le 0) {
    Fail "geçersiz size_bytes değeri: $SizeBytes" 1
}

# Manifestte parça listesi yoksa 4 eşit parçaya böl
if ($PartNames.Count -eq 0) {
    $n = 4
    $base = [int64][math]::Floor($SizeBytes / $n)
    $rem = [int64]($SizeBytes - ($base * $n))
    for ($i = 1; $i -le $n; $i++) {
        [void]$PartNames.Add(('{0}.part-{1:d2}' -f $File, $i))
        if ($i -eq $n) { [void]$PartBytes.Add([int64]($base + $rem)) }
        else { [void]$PartBytes.Add([int64]$base) }
        [void]$PartShas.Add('')
    }
}

# Eksik bayt değerlerini doldur ve toplamı doğrula
$sumParts = [int64]0
for ($i = 0; $i -lt $PartNames.Count; $i++) {
    $pb = [int64]$PartBytes[$i]
    if ($pb -lt 0) {
        $n = $PartNames.Count
        $base = [int64][math]::Floor($SizeBytes / $n)
        $rem = [int64]($SizeBytes - ($base * $n))
        if ($i -eq ($n - 1)) { $pb = [int64]($base + $rem) } else { $pb = [int64]$base }
        $PartBytes[$i] = $pb
    }
    $sumParts += $pb
}
if ($sumParts -ne $SizeBytes) {
    Fail "manifest tutarsız: parça baytları toplamı ($sumParts) != size_bytes ($SizeBytes)" 1
}

# ---------- konumlandırma ----------
if (-not [string]::IsNullOrEmpty($Prefix)) {
    $Output = $Prefix
    $OutputFull = [System.IO.Path]::GetFullPath($Output)
    $OutDir = Split-Path -Parent $OutputFull
    $PartsDir = $OutDir
} else {
    if (-not [string]::IsNullOrEmpty($Dir)) {
        $OutDir = [System.IO.Path]::GetFullPath($Dir)
    } else {
        $OutDir = $ScriptDir
    }
    $OutputFull = Join-Path $OutDir $File
    $PartsDir = $OutDir
}

if (-not (Test-Path -LiteralPath $OutDir -PathType Container)) {
    Fail "dizin bulunamadı: $OutDir" 1
}

$LocalParts = New-Object System.Collections.ArrayList
for ($i = 0; $i -lt $PartNames.Count; $i++) {
    $name = [string]$PartNames[$i]
    if (-not [string]::IsNullOrEmpty($Prefix)) {
        if ($name.StartsWith($File, [System.StringComparison]::Ordinal)) {
            $suffix = $name.Substring($File.Length)
            [void]$LocalParts.Add(($Prefix + $suffix))
        } else {
            [void]$LocalParts.Add((Join-Path $OutDir (Split-Path -Leaf $name)))
        }
    } else {
        [void]$LocalParts.Add((Join-Path $OutDir (Split-Path -Leaf $name)))
    }
}

# ---------- disk alanı ----------
try {
    $root = [System.IO.Path]::GetPathRoot($OutDir)
    $drive = New-Object System.IO.DriveInfo($root)
    $availBytes = [int64]$drive.AvailableFreeSpace
    $needMin = [int64]($SizeBytes + 1048576)
    if ($availBytes -lt $needMin) {
        Fail ("yetersiz disk alanı: boş {0} MiB, gerekli en az {1} MiB — daha geniş bir diske kopyalayıp tekrar deneyin." -f [math]::Floor($availBytes / 1MB), [math]::Floor($needMin / 1MB)) 1
    }
    if ($availBytes -lt ($SizeBytes * 2)) {
        Write-Say ("UYARI: disk alanı {0} MiB; parçalar + birleşik ISO için ~{1} MiB (yaklaşık 13,5 GB) önerilir." -f [math]::Floor($availBytes / 1MB), [math]::Floor(($SizeBytes * 2) / 1MB))
    }
} catch [System.ArgumentException] {
    # UNC/özel yol: disk kontrolü atlanır
}

# ---------- parça kontrolleri ----------
Write-Say ("Sürüm: {0}  Dosya: {1}" -f $(if ($Version) { $Version } else { 'bilinmiyor' }), $File)
Write-Say ("Beklenen boyut: {0} bayt" -f $SizeBytes)
Write-Say ("Beklenen sha256: {0}" -f $ExpectedSha)

for ($i = 0; $i -lt $LocalParts.Count; $i++) {
    $p = [string]$LocalParts[$i]
    $pname = [string]$PartNames[$i]
    $pb = [int64]$PartBytes[$i]
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) {
        Fail ("eksik parça: {0} (beklenen ad: {1})" -f (Split-Path -Leaf $p), $pname) 1
    }
    $actualSize = Get-FileSizeBytes $p
    if ($actualSize -ne $pb) {
        Fail ("parça boyutu hatalı: {0} — beklenen {1} bayt, bulunan {2} bayt. Bu parçayı yeniden indirin: {3}" -f (Split-Path -Leaf $p), $pb, $actualSize, $pname) 1
    }
}
Write-Say ("Parça boyutları tamam ({0} parça)." -f $LocalParts.Count)

# ---------- SHA256SUMS.txt parça doğrulaması ----------
$SumsFile = $null
foreach ($cand in @((Join-Path $PartsDir 'SHA256SUMS.txt'), (Join-Path $PartsDir 'SHA256SUMS'), (Join-Path $ScriptDir 'SHA256SUMS.txt'))) {
    if (Test-Path -LiteralPath $cand -PathType Leaf) { $SumsFile = $cand; break }
}

$sumsHashes = @{}
$verifiedViaSums = $false
if ($SumsFile) {
    $sumsName = Split-Path -Leaf $SumsFile
    foreach ($line in (Get-Content -LiteralPath $SumsFile -Encoding UTF8)) {
        $l = $line.Trim()
        if ($l -eq '' -or $l.StartsWith('#')) { continue }
        $m = [regex]::Match($l, '^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$')
        if ($m.Success) {
            $fn = $m.Groups[2].Value.Trim()
            $fn = $fn -replace '^\.\\', '' -replace '^\./', ''
            $sumsHashes[$fn.ToLowerInvariant()] = $m.Groups[1].Value.ToLowerInvariant()
        }
    }
    $matchedEntries = 0
    foreach ($lp in $LocalParts) {
        $leaf = (Split-Path -Leaf $lp).ToLowerInvariant()
        if ($sumsHashes.ContainsKey($leaf)) { $matchedEntries++ }
    }
    if ($matchedEntries -eq 0) {
        Write-Say ("Bilgi: {0} içinde parça özeti yok; parça sha256 doğrulaması atlandı." -f $sumsName)
    } else {
        if ($matchedEntries -ne $LocalParts.Count) {
            Fail ("{0} içinde tüm parçalar için özet yok ({1}/{2}); dosya eksik veya bozuk." -f $sumsName, $matchedEntries, $LocalParts.Count) 1
        }
        Write-Say ("Parça sha256 doğrulaması: {0}" -f $sumsName)
        for ($i = 0; $i -lt $LocalParts.Count; $i++) {
            $p = [string]$LocalParts[$i]
            $leaf = (Split-Path -Leaf $p).ToLowerInvariant()
            $exp = $sumsHashes[$leaf]
            $got = Get-Sha256Hex $p
            if ($got -ne $exp) {
                Fail ("parça sha256 uyuşmuyor: {0} (beklenen {1}, hesaplanan {2}) — bu parçayı yeniden indirin." -f (Split-Path -Leaf $p), $exp, $got) 1
            }
            Write-Say ("{0}: OK" -f (Split-Path -Leaf $p))
        }
        $verifiedViaSums = $true
    }
} else {
    Write-Say 'Bilgi: SHA256SUMS.txt bulunamadı; parça sha256 doğrulaması manifest/çıktı üzerinden yapılacak.'
}

if (-not $verifiedViaSums) {
    for ($i = 0; $i -lt $LocalParts.Count; $i++) {
        $ps = [string]$PartShas[$i]
        if (-not [string]::IsNullOrEmpty($ps)) {
            $p = [string]$LocalParts[$i]
            $got = Get-Sha256Hex $p
            if ($got -ne $ps.ToLowerInvariant()) {
                Fail ("parça sha256 uyuşmuyor: {0} — beklenen {1}, hesaplanan {2}" -f (Split-Path -Leaf $p), $ps, $got) 1
            }
            Write-Say ("Parça sha256 OK (manifest): {0}" -f (Split-Path -Leaf $p))
        }
    }
}

# ---------- birleştirme ----------
$TmpOut = "$OutputFull.tmp.$PID"
if (Test-Path -LiteralPath $TmpOut) { Remove-Item -LiteralPath $TmpOut -Force -ErrorAction SilentlyContinue }

Write-Say ("Parçalar birleştiriliyor -> {0}" -f (Split-Path -Leaf $OutputFull))
try {
    $fs = [System.IO.File]::Create($TmpOut)
    try {
        foreach ($p in $LocalParts) {
            $in = [System.IO.File]::OpenRead([string]$p)
            try { $in.CopyTo($fs) } finally { $in.Dispose() }
        }
        $fs.Flush()
    } finally {
        $fs.Dispose()
    }

    $mergedSize = Get-FileSizeBytes $TmpOut
    if ($mergedSize -ne $SizeBytes) {
        throw ("birleşik dosya boyutu hatalı: beklenen {0} bayt, oluşan {1} bayt" -f $SizeBytes, $mergedSize)
    }

    Write-Say 'Birleşik ISO sha256 hesaplanıyor...'
    $actualSha = Get-Sha256Hex $TmpOut
    if ($actualSha -ne $ExpectedSha) {
        throw ("birleşik ISO sha256 uyuşmuyor!`nbeklenen:  {0}`nhesaplanan: {1}`nGeçici dosya silindi; bozuk veya eksik ISO bırakılmadı." -f $ExpectedSha, $actualSha)
    }

    Move-Item -LiteralPath $TmpOut -Destination $OutputFull -Force
    $TmpOut = $null
    Write-Say ("TAMAM: {0} oluşturuldu ve doğrulandı." -f (Split-Path -Leaf $OutputFull))
    Write-Say ("  Boyut : {0} bayt" -f $mergedSize)
    Write-Say ("  SHA256: {0}" -f $actualSha)
    Write-Say "ISO hazır. USB'ye yazmadan önce hedef diski kontrol edin (Rufus DD modu veya Ventoy önerilir)."
    exit 0
} catch {
    if ($TmpOut -and (Test-Path -LiteralPath $TmpOut)) {
        Remove-Item -LiteralPath $TmpOut -Force -ErrorAction SilentlyContinue
    }
    Fail $_.Exception.Message 1
}
