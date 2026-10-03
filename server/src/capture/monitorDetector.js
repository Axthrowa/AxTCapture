import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { getConfig } from '../config.js';

const getDirname = () => {
  try {
    if (typeof __dirname !== 'undefined') return __dirname;
  } catch (e) {}
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch (e) {
    return process.cwd();
  }
};
const __dirname_val = getDirname();

let cachedMonitors = null;
let lastDetectTime = 0;

export function getMonitors(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedMonitors && (now - lastDetectTime < 45000)) {
    return cachedMonitors;
  }

  const psScriptPath = path.join(__dirname_val, 'get_monitors.ps1');
  let output = '';

  try {
    if (fs.existsSync(psScriptPath)) {
      output = execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${psScriptPath}"`, { timeout: 4000 }).toString().trim();
    } else {
      const inlineCmd = `Add-Type -AssemblyName System.Windows.Forms; $screens = [System.Windows.Forms.Screen]::AllScreens; for ($i = 0; $i -lt $screens.Count; $i++) { $s = $screens[$i]; Write-Output "$($s.DeviceName);$($s.Primary);$($s.Bounds.X);$($s.Bounds.Y);$($s.Bounds.Width);$($s.Bounds.Height)" }`;
      const b64 = Buffer.from(inlineCmd, 'utf16le').toString('base64');
      output = execSync(`powershell -NoProfile -EncodedCommand ${b64}`, { timeout: 4000 }).toString().trim();
    }

    const lines = output.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const monitors = lines.map((line, idx) => {
      const parts = line.split(';');
      const deviceName = parts[0] || `\\\\.\\DISPLAY${idx + 1}`;
      const isPrimary = parts[1]?.toLowerCase() === 'true';
      const x = parseInt(parts[2], 10) || 0;
      const y = parseInt(parts[3], 10) || 0;
      const width = parseInt(parts[4], 10) || 1920;
      const height = parseInt(parts[5], 10) || 1080;

      return {
        id: deviceName,
        index: idx,
        name: `Monitör ${idx + 1} (${width}x${height}${isPrimary ? ' - Birincil Oyun Ekranı' : ' - İkincil Ekran'})`,
        isPrimary,
        x,
        y,
        width,
        height,
        videoSize: `${width}x${height}`,
        label: isPrimary ? 'Birincil Oyun Ekranı' : `İkincil Ekran (${idx + 1})`
      };
    });

    if (monitors.length > 0) {
      cachedMonitors = monitors;
      lastDetectTime = now;
      console.log(`[MonitorDetector] 🖥️ Detected ${monitors.length} screen(s). Primary: ${monitors.find(m => m.isPrimary)?.name || monitors[0].name}`);
      return monitors;
    }
  } catch (err) {
    console.warn('[MonitorDetector] Detection error, using primary default:', err.message);
  }

  // Safe fallback: 2560x1440 / 1920x1080 single primary display at (0,0)
  const fallback = [{
    id: '\\\\.\\DISPLAY1',
    index: 0,
    name: 'Monitör 1 (2560x1440 - Birincil Oyun Ekranı)',
    isPrimary: true,
    x: 0,
    y: 0,
    width: 2560,
    height: 1440,
    videoSize: '2560x1440',
    label: 'Birincil Oyun Ekranı'
  }];
  cachedMonitors = fallback;
  return fallback;
}

export function getSelectedMonitor(targetId = null) {
  const monitors = getMonitors();
  const config = getConfig();
  const requestedId = targetId || config?.capture?.monitorId || 'primary';

  if (requestedId && requestedId !== 'primary') {
    const matched = monitors.find(m => 
      m.id.toLowerCase() === requestedId.toLowerCase() ||
      m.id.toLowerCase().includes(requestedId.toLowerCase()) ||
      String(m.index) === String(requestedId)
    );
    if (matched) return matched;
  }

  // Always default to Primary Gaming Monitor
  const primary = monitors.find(m => m.isPrimary);
  return primary || monitors[0];
}

export function getFfmpegScreenCaptureArgs(fps = 60, targetId = null) {
  const monitor = getSelectedMonitor(targetId);
  return {
    monitor,
    inputArgs: [
      '-f', 'gdigrab',
      '-framerate', String(fps),
      '-offset_x', String(monitor.x),
      '-offset_y', String(monitor.y),
      '-video_size', monitor.videoSize,
      '-i', 'desktop'
    ]
  };
}
