@echo off
rem AxT Capture: imzasiz paket (kurulum + tasinabilir exe) olusturur ve masaustune kopyalar. Gunluk: scripts\paketle.log
cd /d "%~dp0.."
set LOG=%~dp0paketle.log
echo == paketle %DATE% %TIME% == > "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fetch-ffmpeg.ps1" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo FFMPEG_EXIT=%ERRORLEVEL% >> "%LOG%"
  exit /b 1
)
call npx tauri build --config src-tauri\tauri.ffmpeg.json >> "%LOG%" 2>&1
echo BUILD_EXIT=%ERRORLEVEL% >> "%LOG%"
rem Surum tek kaynaktan: package.json (degistirmek icin: node scripts\set-version.mjs x.y.z)
set VER=
for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set VER=%%v
if "%VER%"=="" (
  echo SURUM_OKUNAMADI >> "%LOG%"
  exit /b 1
)
echo VER=%VER% >> "%LOG%"
set OUT=%USERPROFILE%\Desktop\AxT Capture %VER%
if not exist "%OUT%" mkdir "%OUT%"
copy /y "src-tauri\target\release\bundle\nsis\AxT Capture_%VER%_x64-setup.exe" "%OUT%\" >> "%LOG%" 2>&1
copy /y "src-tauri\target\release\axt-capture.exe" "%OUT%\AxT Capture %VER% (tasinabilir).exe" >> "%LOG%" 2>&1
if exist "docs\SURUM_%VER%.md" copy /y "docs\SURUM_%VER%.md" "%OUT%\Surum notlari %VER%.md" >> "%LOG%" 2>&1
echo COPY_EXIT=%ERRORLEVEL% >> "%LOG%"
echo DONE >> "%LOG%"
