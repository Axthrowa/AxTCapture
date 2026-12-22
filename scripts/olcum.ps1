# Çalışan AxT Capture'ın (kendisi + WebView2 + ffmpeg alt süreçleri) yükünü ölçer ve
# docs/OLCUM.md'ye yapıştırılabilir bir tablo satırı yazar. Hiçbir şeyi değiştirmez.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\olcum.ps1 -Etiket "tepsi, oyun yok"
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\olcum.ps1 -Etiket "kayıt açık" -Oyun TslGame.exe
#
# -Oyun verilirse o oyunun FPS'i de ölçülür. Bunun için PresentMon.exe PATH'te olmalı (ya da
# -PresentMon <yol>) ve PowerShell yönetici olarak açılmalı. Betik hiçbir şey indirmez.
param(
    [string]$Etiket = "ölçüm",
    [int]$Saniye = 30,
    [string]$Surec = "axt-capture",
    [int]$Id = 0,
    [string]$Oyun = "",
    [string]$PresentMon = "PresentMon.exe"
)
$ErrorActionPreference = "Stop"

if (-not $Id) {
    $found = Get-Process -Name $Surec -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1
    if (-not $found) { throw "$Surec çalışmıyor. Önce uygulamayı aç." }
    $Id = $found.Id
}

# Sürecin kendisi ve bütün alt süreçleri.
function Get-Tree([int]$root) {
    $children = @{}
    foreach ($p in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId) {
        $children[[int]$p.ParentProcessId] += @([int]$p.ProcessId)
    }
    $seen = @{}
    $queue = @($root)
    while ($queue.Count) {
        $next = @()
        foreach ($p in $queue) {
            if (-not $seen[$p]) { $seen[$p] = $true; if ($children[$p]) { $next += $children[$p] } }
        }
        $queue = $next
    }
    $seen.Keys
}

$fpsFile = $null
if ($Oyun) {
    $fpsFile = Join-Path $env:TEMP ("axt-fps-{0}.csv" -f [guid]::NewGuid())
    $fps = Start-Process $PresentMon -PassThru -WindowStyle Hidden -ArgumentList @(
        "--process_name", $Oyun, "--timed", $Saniye, "--terminate_after_timed", "--no_console_stats",
        "--stop_existing_session", "--v1_metrics", "--output_file", "`"$fpsFile`"")
}

$cpu = @{}      # pid -> ilk ve son işlemci süresi
$memory = @(); $gpu = @(); $encode = @()
$clock = [Diagnostics.Stopwatch]::StartNew()
$first = $true
while ($first -or $clock.Elapsed.TotalSeconds -lt $Saniye) {
    $tree = @(Get-Tree $Id)
    $bytes = 0
    foreach ($p in $tree) {
        $process = Get-Process -Id $p -ErrorAction SilentlyContinue
        if (-not $process) { continue }
        $used = $process.TotalProcessorTime.TotalSeconds
        # Ölçüm sırasında açılan sürecin bütün süresi sayılır.
        if (-not $cpu[$p]) { $cpu[$p] = @($(if ($first) { $used } else { 0 }), $used) } else { $cpu[$p][1] = $used }
        $bytes += $process.PrivateMemorySize64
    }
    if ($first) { $clock.Restart() }
    $first = $false
    $memory += $bytes / 1MB
    # Sayaç adları Windows diline göre değişir; CIM sınıfı her dilde aynıdır.
    $engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^pid_(\d+)_' -and $tree -contains [int]$Matches[1] }
    $gpu += [double](($engines | Where-Object { $_.Name -match 'engtype_3D' } | Measure-Object UtilizationPercentage -Sum).Sum)
    $encode += [double](($engines | Where-Object { $_.Name -match 'engtype_VideoEncode' } | Measure-Object UtilizationPercentage -Sum).Sum)
    Start-Sleep -Milliseconds 1000
}
$elapsed = $clock.Elapsed.TotalSeconds
$used = ($cpu.Values | ForEach-Object { $_[1] - $_[0] } | Measure-Object -Sum).Sum
$percent = 100 * $used / $elapsed / [Environment]::ProcessorCount

$rate = "-"
if ($fpsFile) {
    [void]$fps.WaitForExit(15000)
    $times = @(Import-Csv $fpsFile | ForEach-Object { [double]::Parse($_.msBetweenPresents, [Globalization.CultureInfo]::InvariantCulture) } | Sort-Object)
    if ($times.Count) {
        $slow = $times[[math]::Floor($times.Count * 0.99)]
        $rate = "{0:N0} / {1:N0}" -f (1000 / ($times | Measure-Object -Average).Average), (1000 / $slow)
    }
    Remove-Item $fpsFile -ErrorAction SilentlyContinue
}

function Mean($values) { ($values | Measure-Object -Average).Average }
"| Durum | İşlemci % | Özel bellek MB | GPU 3D % | GPU kodlayıcı % | Oyun FPS (ort. / en yavaş %1) |"
"|---|---|---|---|---|---|"
"| $Etiket | {0:N2} | {1:N0} | {2:N1} | {3:N1} | $rate |" -f $percent, (Mean $memory), (Mean $gpu), (Mean $encode)
