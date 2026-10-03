@echo off
title AxTCapture - Native Desktop Studio
cd /d "%~dp0"
echo ======================================================
echo    AxTCapture - Pro Esports Clip Studio
echo    NVIDIA GeForce RTX 5070 Dual NVENC AV1
echo    Masaustu Penceresi Baslatiliyor...
echo ======================================================
echo.

if exist "dist-electron\win-unpacked\AxTCapture.exe" (
  start "" "dist-electron\win-unpacked\AxTCapture.exe"
) else (
  npx electron desktop/main.cjs
)
