# Paketlenecek FFmpeg'i (LGPL, paylaşımlı DLL'li derleme) src-tauri\binaries\ffmpeg\ altına indirir.
# Sürüm ve SHA-256 sabittir; özet tutmazsa hiçbir dosya yazılmaz. Zaten indirilmişse bir şey yapmaz.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\fetch-ffmpeg.ps1
#
# Paketlemede kullanım: npx tauri build --config src-tauri\tauri.ffmpeg.json
# Sürümü yükseltmek için aşağıdaki üç değeri birlikte değiştir (gh release view <etiket> -R FFmpeg-Builds/FFmpeg-Builds).
# Yalnızca ay sonu derlemesi seç: günlük derlemeler iki hafta sonra silinir ve adres 404 verir.
$Name = "ffmpeg-n8.1.3-1018-g945159fc5b-win64-lgpl-shared-8.1"
$Url = "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/$Name.zip"
$Sha256 = "ee25bbe9f737686b2184ff119cada3f3db3371e73d9a5839c63feaee84537d4e"

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root "src-tauri\binaries\ffmpeg"
$stamp = Join-Path $dest "SOURCE.txt"

if ((Test-Path $stamp) -and ((Get-Content $stamp -Raw) -match [regex]::Escape($Name))) {
    Write-Host "FFmpeg hazır: $dest"
    return
}

$work = Join-Path ([IO.Path]::GetTempPath()) "axt-ffmpeg-$PID"
New-Item -ItemType Directory -Force $work | Out-Null
try {
    $zip = Join-Path $work "$Name.zip"
    Write-Host "İndiriliyor: $Url"
    Invoke-WebRequest -Uri $Url -OutFile $zip -UseBasicParsing
    $hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $Sha256) { throw "SHA-256 uyuşmuyor: beklenen $Sha256, gelen $hash" }

    Expand-Archive $zip -DestinationPath $work -Force
    $bin = Join-Path $work "$Name\bin"
    foreach ($exe in "ffmpeg.exe", "ffprobe.exe") {
        if (-not (Test-Path (Join-Path $bin $exe))) { throw "Arşivde $exe yok: $bin" }
    }

    # Oyun yakalama gfxcapture filtresine dayanır; yoksa bu derleme işe yaramaz.
    $filters = & (Join-Path $bin "ffmpeg.exe") -hide_banner -filters 2>&1 | Out-String
    if ($filters -notmatch "\bgfxcapture\b") { throw "Bu FFmpeg derlemesinde gfxcapture filtresi yok." }

    if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
    New-Item -ItemType Directory -Force $dest | Out-Null
    Copy-Item (Join-Path $bin "ffmpeg.exe"), (Join-Path $bin "ffprobe.exe") $dest
    Copy-Item (Join-Path $bin "*.dll") $dest
    Copy-Item (Join-Path $work "$Name\LICENSE.txt") (Join-Path $dest "LICENSE.txt")
    # LGPL: kaynağın nereden alınabileceği kurulumla birlikte dağıtılır.
    $commit = ($Name -split "-")[3].TrimStart("g")
    @(
        "AxT Capture ile gelen FFmpeg: $Name"
        "Lisans: GNU LGPL 2.1 veya üstü (LICENSE.txt)."
        "Derleme: $Url"
        "Derleme betikleri: https://github.com/FFmpeg-Builds/FFmpeg-Builds"
        "FFmpeg kaynak kodu (commit $commit): https://github.com/FFmpeg/FFmpeg/tree/$commit"
        "SHA-256 (zip): $Sha256"
    ) | Set-Content -Encoding UTF8 $stamp
    Write-Host "FFmpeg hazır: $dest"
} finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
