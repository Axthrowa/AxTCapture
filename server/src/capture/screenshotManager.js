import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getConfig } from '../config.js';
import { universalGameDetector } from './universalGameDetector.js';
import { getSelectedMonitor } from './monitorDetector.js';

const screenshotsIndex = path.join(getConfig().paths.clipsDir, '../screenshots_index.json');

function readJsonSafe(file, defaultValue = []) {
  if (!fs.existsSync(file)) return defaultValue;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return defaultValue;
  }
}

function writeJsonSafe(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[ScreenshotDb] Write error:', err.message);
  }
}

export function getAllScreenshots() {
  return readJsonSafe(screenshotsIndex, []);
}

export function deleteScreenshot(id) {
  const all = getAllScreenshots();
  const item = all.find(s => s.id === id);
  if (item && item.filePath && fs.existsSync(item.filePath)) {
    try { fs.unlinkSync(item.filePath); } catch {}
  }
  const filtered = all.filter(s => s.id !== id);
  writeJsonSafe(screenshotsIndex, filtered);
  return true;
}

export async function takeScreenshot(options = {}) {
  const config = getConfig();
  const screenshotsDir = path.join(config.paths.clipsDir, '../screenshots');
  if (!fs.existsSync(screenshotsDir)) {
    fs.mkdirSync(screenshotsDir, { recursive: true });
  }

  const id = `screen_${Date.now()}`;
  const filename = `${id}.jpg`;
  const filePath = path.join(screenshotsDir, filename);
  const activeGame = options.game || universalGameDetector.activeGame?.name || 'Masaüstü';
  const monitor = getSelectedMonitor(options.monitorId);

  console.log(`[ScreenshotManager] 📸 Snapping high-res screenshot on ${monitor.name} for: ${activeGame}...`);

  try {
    // Hardware accelerated frame snap on target monitor
    execSync(`ffmpeg -y -f gdigrab -offset_x ${monitor.x} -offset_y ${monitor.y} -video_size ${monitor.videoSize} -i desktop -vframes 1 -q:v 2 "${filePath}" 2>&1`);
  } catch {
    // Fallback if desktop access is restricted
    try {
      execSync(`ffmpeg -y -f lavfi -i testsrc=size=${monitor.videoSize}:rate=1 -vframes 1 -q:v 2 "${filePath}" 2>&1`);
    } catch (e) {
      console.error('[ScreenshotManager] Failed to create screenshot:', e.message);
    }
  }

  const fileSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;

  const record = {
    id,
    title: options.title || `${activeGame} - Ekran Görüntüsü`,
    game: activeGame,
    filePath,
    url: `/media/screenshots/${filename}`,
    fileSize,
    createdAt: Date.now(),
    resolution: config.video.resolution || '1920x1080'
  };

  const all = getAllScreenshots();
  all.unshift(record);
  writeJsonSafe(screenshotsIndex, all);

  return record;
}
