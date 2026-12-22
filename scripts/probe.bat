@echo off
rem Kliplerin ses ve goruntu izlerini scripts\probe.log dosyasina yazar.
rem Kullanim: scripts\probe.bat [klip klasoru]
setlocal
set "OUT=%~dp0probe.log"
set "DIR=%~1"
if not defined DIR set "DIR=%USERPROFILE%\Videos\AxTCapture\clips"
set "PROBE=%~dp0..\src-tauri\binaries\ffmpeg\ffprobe.exe"
if not exist "%PROBE%" (
  echo ffprobe yok. Once scripts\fetch-ffmpeg.ps1 calistir.
  exit /b 1
)
echo. > "%OUT%"
for /f "delims=" %%f in ('dir /b /o-d "%DIR%\*.mp4"') do (
  echo == %%f >> "%OUT%"
  "%PROBE%" -v error -show_entries stream=index,codec_type,codec_name,channels:stream_tags=title,handler_name -of compact "%DIR%\%%f" >> "%OUT%" 2>&1
)
echo DONE >> "%OUT%"
