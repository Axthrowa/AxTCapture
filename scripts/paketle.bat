@echo off
rem AxT Capture: imzasiz paket (kurulum + tasinabilir exe) olusturur ve masaustune kopyalar. Gunluk: scripts\paketle.log
cd /d "%~dp0.."
set LOG=%~dp0paketle.log
echo == paketle %DATE% %TIME% == > "%LOG%"
call npx tauri build >> "%LOG%" 2>&1
echo BUILD_EXIT=%ERRORLEVEL% >> "%LOG%"
set VER=2.7.0
set OUT=%USERPROFILE%\Desktop\AxT Capture %VER%
if not exist "%OUT%" mkdir "%OUT%"
copy /y "src-tauri\target\release\bundle\nsis\AxT Capture_%VER%_x64-setup.exe" "%OUT%\" >> "%LOG%" 2>&1
copy /y "src-tauri\target\release\axt-capture.exe" "%OUT%\AxT Capture %VER% (tasinabilir).exe" >> "%LOG%" 2>&1
if exist "docs\SURUM_%VER%.md" copy /y "docs\SURUM_%VER%.md" "%OUT%\Surum notlari %VER%.md" >> "%LOG%" 2>&1
echo COPY_EXIT=%ERRORLEVEL% >> "%LOG%"
echo DONE >> "%LOG%"
