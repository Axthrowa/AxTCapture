@echo off
set OUT=%~dp0probe.log
echo. > "%OUT%"
for /f "delims=" %%f in ('dir /b /o-d "%USERPROFILE%\Videos\AxTCapture\clips\*.mp4"') do (
  echo == %%f >> "%OUT%"
  ffprobe -v error -show_entries stream=index,codec_type,codec_name,channels:stream_tags=title,handler_name -of compact "%USERPROFILE%\Videos\AxTCapture\clips\%%f" >> "%OUT%" 2>&1
)
echo DONE >> "%OUT%"
