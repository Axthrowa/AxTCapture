@echo off
rem AxT Capture: acik surumu kapatir ve gelistirme surumunu baslatir (npm run desktop).
cd /d "%~dp0.."
taskkill /f /im "AxT Capture 2.5.0 (tasinabilir).exe" >nul 2>&1
taskkill /f /im "AxT Capture.exe" >nul 2>&1
taskkill /f /im "axt-capture.exe" >nul 2>&1
rem Onceki gelistirme sunucusu (vite, 1420) acik kaldiysa kapat
for /f "tokens=5" %%p in ('netstat -ano ^| findstr :1420 ^| findstr LISTENING') do taskkill /f /pid %%p >nul 2>&1
rem Eski oturumun log dosyayi birakmasini bekle
timeout /t 3 /nobreak >nul
set LOG=%~dp0gelistir.log
del "%LOG%" >nul 2>&1
if exist "%LOG%" set LOG=%~dp0gelistir-%RANDOM%.log
echo [%DATE% %TIME%] baslatiliyor > "%LOG%"
call npm run desktop >> "%LOG%" 2>&1
