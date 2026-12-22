# İmzalı sürüm üretir: kurulum dosyası, imzası, taşınabilir exe ve otomatik güncelleme için latest.json.
#
#   powershell -File scripts\release.ps1 -BaseUrl "https://cdn.ornek.com/axt" -Notes "Yenilikler..."
#
# -BaseUrl: kurulum dosyasının yükleneceği herkese açık klasör. latest.json'ı ve kurulum dosyasını
# oraya yükle; uygulamada Ayarlar → Windows → Güncellemeler alanına "<BaseUrl>/latest.json" yaz.
# İmza anahtarı: %USERPROFILE%\.tauri\axtcapture.key (depoya girmez, yedekle; kaybolursa eski
# sürümler yeni güncellemeleri kabul etmez).
#
# Kod imzası (SmartScreen uyarısını kaldırır): bir kod imzalama sertifikası Windows sertifika
# deposuna kurulduktan sonra parmak izini -CertThumbprint ile ver. Verilmezse exe imzasız kalır.
param(
    [string]$BaseUrl = "",
    [string]$Notes = "",
    [string]$KeyPath = "$env:USERPROFILE\.tauri\axtcapture.key",
    [string]$CertThumbprint = "",
    [string]$TimestampUrl = "http://timestamp.digicert.com"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$conf = Get-Content (Join-Path $root "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$version = $conf.version
if (-not (Test-Path $KeyPath)) { throw "İmza anahtarı bulunamadı: $KeyPath" }
if (-not $Notes) {
    # Notlar verilmediyse docs\SURUM_x.y.z.md, yoksa docs\SURUM_x.y.0.md'nin ilk başlığı.
    $base = ($version -split '-')[0]
    $minor = $base.Substring(0, $base.LastIndexOf('.'))
    $file = @("SURUM_$version.md", "SURUM_$minor.0.md") | ForEach-Object { Join-Path $root "docs\$_" } | Where-Object { Test-Path $_ } | Select-Object -First 1
    $title = if ($file) { (Get-Content $file -Encoding UTF8 | Where-Object { $_ -match '^#' } | Select-Object -First 1) -replace '^#+\s*', '' }
    $Notes = if ($title) { "$title. Ayrıntılar: docs/$(Split-Path -Leaf $file)" } else { "AxT Capture $version" }
}

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $KeyPath -Raw
# Parola: ortamda verilmişse (surum.bat sorar) o kullanılır, yoksa parolasız anahtar varsayılır.
if ($null -eq $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "" }
$bundle = @{ createUpdaterArtifacts = $true }
if ($CertThumbprint) {
    $bundle.windows = @{ certificateThumbprint = $CertThumbprint; digestAlgorithm = "sha256"; timestampUrl = $TimestampUrl }
}
$override = Join-Path $env:TEMP "axt-release-config.json"
@{ bundle = $bundle } | ConvertTo-Json -Depth 5 | Set-Content -Encoding ascii $override
Push-Location $root
try {
    & (Join-Path $PSScriptRoot "fetch-ffmpeg.ps1")
    npx tauri build --config src-tauri\tauri.ffmpeg.json --config $override
    if ($LASTEXITCODE -ne 0) { throw "Derleme başarısız." }
} finally {
    Pop-Location
    Remove-Item $override -ErrorAction SilentlyContinue
}
if (-not $CertThumbprint) { Write-Warning "Kod imzası yok: Windows SmartScreen ilk açılışta uyarı gösterebilir." }

$nsis = Join-Path $root "src-tauri\target\release\bundle\nsis"
$setup = Get-ChildItem $nsis -Filter "*_${version}_x64-setup.exe" | Select-Object -First 1
$sig = Get-Item "$($setup.FullName).sig"
$out = Join-Path $root "cikti\$version"
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $setup.FullName $out -Force
Copy-Item $sig.FullName $out -Force
Copy-Item (Join-Path $root "src-tauri\target\release\axt-capture.exe") (Join-Path $out "AxT Capture $version (tasinabilir).exe") -Force

if (-not $BaseUrl) {
    Write-Warning "-BaseUrl verilmedi: latest.json yazılmadı. Dosyaları yükleyeceğin adresle betiği yeniden çalıştır."
    Write-Host "Hazır: $out"
    return
}
$name = [Uri]::EscapeDataString($setup.Name)
$manifest = [ordered]@{
    version   = $version
    notes     = $Notes
    pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    platforms = @{
        "windows-x86_64" = @{
            signature = (Get-Content $sig.FullName -Raw).Trim()
            url       = "$($BaseUrl.TrimEnd('/'))/$name"
        }
    }
}
$manifest | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 (Join-Path $out "latest.json")
Write-Host "Hazır: $out"
Write-Host "Yükle: $($setup.Name) ve latest.json -> $BaseUrl"
