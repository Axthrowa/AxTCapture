@echo off
rem AxT Capture: derleme ve testleri calistirir, ciktiyi scripts\kontrol.log dosyasina yazar.
cd /d "%~dp0.."
set LOG=%~dp0kontrol.log
echo == npm run build == > "%LOG%"
call npm run build >> "%LOG%" 2>&1
echo NPM_EXIT=%ERRORLEVEL% >> "%LOG%"
cd src-tauri
echo == cargo test == >> "%LOG%"
cargo test --lib --no-fail-fast >> "%LOG%" 2>&1
echo CARGO_EXIT=%ERRORLEVEL% >> "%LOG%"
echo DONE >> "%LOG%"
