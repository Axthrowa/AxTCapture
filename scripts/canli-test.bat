@echo off
rem AxT Capture FAZ N: gercek ekran/ses ve gercek dosyalarla uctan uca testler. Cikti: scripts\canli.log
rem Ekran ~40 sn kaydedilir (masaustu). Oyun acikken calistirma.
setlocal
cd /d "%~dp0..\src-tauri"
set LOG=%~dp0canli.log
set ROOT=%TEMP%\axt-canli
if exist "%ROOT%" rmdir /s /q "%ROOT%"
mkdir "%ROOT%"
set AXT_SAMPLE_CLIP=%USERPROFILE%\Videos\AxTCapture\test\test_ses_izleri.mp4
echo == AxT canli testler %DATE% %TIME% == > "%LOG%"
echo ornek: %AXT_SAMPLE_CLIP% >> "%LOG%"
if not exist "%AXT_SAMPLE_CLIP%" echo ORNEK_KLIP_YOK >> "%LOG%"

echo. >> "%LOG%"
echo == 1/5 cihazlar ve sistem yuku == >> "%LOG%"
set AXT_PROBE=devices
cargo test --lib local_device_probe -- --nocapture --test-threads=1 >> "%LOG%" 2>&1
echo T1_EXIT=%ERRORLEVEL% >> "%LOG%"
set AXT_PROBE=

echo. >> "%LOG%"
echo == 2/5 tampon - klip - aralik - oturum - ekran goruntusu (gercek yakalama) == >> "%LOG%"
set AXT_LIVE_TEST=%ROOT%\canli1
cargo test --lib replay_clip_and_session_end_to_end -- --nocapture --test-threads=1 >> "%LOG%" 2>&1
echo T2_EXIT=%ERRORLEVEL% >> "%LOG%"
set AXT_LIVE_TEST=

echo. >> "%LOG%"
echo == 3/5 bagli klasor, yedek disk, kamerasiz devam == >> "%LOG%"
set AXT_LIVE_TEST2=%ROOT%\canli2
cargo test --lib package2_end_to_end -- --nocapture --test-threads=1 >> "%LOG%" 2>&1
echo T3_EXIT=%ERRORLEVEL% >> "%LOG%"
set AXT_LIVE_TEST2=

echo. >> "%LOG%"
echo == 4/5 editor ses miksi ve bicim donusturme (gercek ffmpeg) == >> "%LOG%"
set AXT_EDITOR_TEST=%ROOT%\editor
cargo test --lib real_ffmpeg_graph_and_convert -- --nocapture --test-threads=1 >> "%LOG%" 2>&1
echo T4_EXIT=%ERRORLEVEL% >> "%LOG%"
set AXT_EDITOR_TEST=

echo. >> "%LOG%"
echo == 5/5 Faz M: supercut, son silinenler, yeniden bagla, maclara bol, yedek == >> "%LOG%"
set AXT_LIVE_TEST3=%ROOT%\faz-m
cargo test --lib phase_m_features_end_to_end -- --nocapture --test-threads=1 >> "%LOG%" 2>&1
echo T5_EXIT=%ERRORLEVEL% >> "%LOG%"
set AXT_LIVE_TEST3=

echo. >> "%LOG%"
echo == ffprobe: uretilen videolar == >> "%LOG%"
for /r "%ROOT%" %%f in (*.mp4 *.mkv) do (
  echo %%f >> "%LOG%"
  ffprobe -v error -show_entries stream=codec_type,codec_name:format=duration -of compact "%%f" >> "%LOG%" 2>&1
)
echo DONE >> "%LOG%"
endlocal
