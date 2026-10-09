# İmzalı sürüm üretir: kurulum dosyası, imzası, taşınabilir exe ve otomatik güncelleme için latest.json.
#
#   powershell -File scripts\release.ps1 -BaseUrl "https://cdn.ornek.com/axt" -Notes "Yenilikler..."
#
# -BaseUrl: kurulum dosyasının yükleneceği herkese açık klasör. latest.json'ı ve kurulum dosyasını
# oraya yükle; uygulamada Ayarlar → Windows → Güncellemeler alanına "<BaseUrl>/latest.json" yaz.
# İmza anahtarı: %USERPROFILE%\.tauri\axtcapture.key (depoya girmez, yedekle; kaybolursa eski
# sürümler yeni güncellemeleri kabul etmez).
param(
    [Parameter(Mandatory = $true)][string]$BaseUrl,
    [string]$Notes = "",
    [string]$KeyPath = "$env:USERPROFILE\.tauri\axtcapture.key"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$conf = Get-Content (Join-Path $root "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$version = $conf.version
if (-not (Test-Path $KeyPath)) { throw "İmza anahtarı bulunamadı: $KeyPath" }

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $KeyPath -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
Push-Location $root
try {
    npx tauri build --config '{\"bundle\":{\"createUpdaterArtifacts\":true}}'
    if ($LASTEXITCODE -ne 0) { throw "Derleme başarısız." }
} finally {
    Pop-Location
}

$nsis = Join-Path $root "src-tauri\target\release\bundle\nsis"
$setup = Get-ChildItem $nsis -Filter "*_${version}_x64-setup.exe" | Select-Object -First 1
$sig = Get-Item "$($setup.FullName).sig"
$out = Join-Path $root "cikti\$version"
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $setup.FullName $out -Force
Copy-Item $sig.FullName $out -Force
Copy-Item (Join-Path $root "src-tauri\target\release\axt-capture.exe") (Join-Path $out "AxT Capture $version (tasinabilir).exe") -Force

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
