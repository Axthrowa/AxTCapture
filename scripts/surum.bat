@echo off
rem AxT Capture: imzali surum paketi (release.ps1). Cikti: cikti\<surum>\ , gunluk: scripts\surum.log
rem Guncelleme sunucusu adresin varsa: surum.bat https://adres/klasor
rem Imza anahtarinin parolasi sorulur (ekranda gorunmez, diske yazilmaz).
cd /d "%~dp0.."
set LOG=%~dp0surum.log
set BASEURL=%~1
echo == surum %DATE% %TIME% == > "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = Read-Host 'Imza anahtari parolasi (parola yoksa Enter)' -AsSecureString; $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)); $code = 0; try { & (Join-Path '%~dp0' 'release.ps1') -BaseUrl $env:BASEURL -Notes 'AxT Capture 2.7.0: Premiere tarzi zaman cizelgesi, daha kucuk videolar, yeni logo. Ayrintilar docs/SURUM_2.7.0.md' *>&1 | ForEach-Object { $_; Add-Content -Path $env:LOG -Value ($_ | Out-String).TrimEnd() -Encoding UTF8 } } catch { $m = $_ | Out-String; Write-Host $m; Add-Content -Path $env:LOG -Value $m -Encoding UTF8; $code = 1 }; exit $code"
echo RELEASE_EXIT=%ERRORLEVEL% >> "%LOG%"
echo DONE >> "%LOG%"
echo.
echo Bitti. Ayrintilar: scripts\surum.log
pause
