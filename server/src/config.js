import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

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

function resolveDataDir() {
  if (process.env.AXT_DATA_DIR) {
    return process.env.AXT_DATA_DIR;
  }
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'data');
  }
  const localDataDir = path.resolve(__dirname_val, '../../data');
  try {
    if (!fs.existsSync(localDataDir)) {
      fs.mkdirSync(localDataDir, { recursive: true });
    }
    const testFile = path.join(localDataDir, '.test');
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
    return localDataDir;
  } catch (e) {
    const userVideos = path.join(process.env.USERPROFILE || process.env.APPDATA || '.', 'Videos', 'AxTCapture');
    if (!fs.existsSync(userVideos)) {
      fs.mkdirSync(userVideos, { recursive: true });
    }
    return userVideos;
  }
}

const dataDir = resolveDataDir();
const clipsDir = path.join(dataDir, 'clips');
const tempBufferDir = path.join(dataDir, 'temp_buffer');
const configFile = path.join(dataDir, 'config.json');

// Ensure directories exist
for (const dir of [dataDir, clipsDir, tempBufferDir]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const defaultConfig = {
  port: 38400,
  gsiPort: 31337,
  video: {
    resolution: '2560x1440',
    fps: 60,
    encoder: 'av1_nvenc', // Priority: av1_nvenc -> hevc_nvenc -> h264_nvenc
    bitrate: '30M',
    preset: 'p4',       // p4 / p5 = low latency high performance on NVENC
    cq: 23,             // Constant Quality (CQP)
    audioBitrate: '192k'
  },
  session: {
    resolution: '2560x1440',
    fps: 60,
    encoder: 'av1_nvenc',
    bitrate: '30M',
    cq: 23,
    separateAudio: true
  },
  buffer: {
    durationSeconds: 60, // Keep rolling 60s in circular memory buffer
    preRollSeconds: 15,  // 15 seconds before event
    postRollSeconds: 5   // 5 seconds after event
  },
  capture: {
    mode: 'desktop_duplication', // 'desktop_duplication' | 'window' | 'gdi'
    targetWindow: '',
    separateAudioTracks: true,
    recordMic: true
  },
  hotkey: {
    saveClip: 'F8',
    saveExtendedClip: 'Alt+F8'
  },
  autoCapture: {
    cs2: { enabled: true, kill: true, death: true, assist: true, ace: true, clutch: true },
    lol: { enabled: true, kill: true, death: true, dragon: true, baron: true, ace: true },
    valorant: { enabled: true, hotkeyOnly: true }
  },
  paths: {
    clipsDir,
    tempBufferDir,
    steamCs2ConfigPath: ''
  }
};

let currentConfig = { ...defaultConfig };

if (fs.existsSync(configFile)) {
  try {
    const raw = fs.readFileSync(configFile, 'utf8');
    currentConfig = { ...defaultConfig, ...JSON.parse(raw) };
  } catch (err) {
    console.warn('[Config] Failed to parse config.json, using defaults:', err.message);
  }
}

export function getConfig() {
  return currentConfig;
}

export function updateConfig(newConfig) {
  currentConfig = {
    ...currentConfig,
    ...newConfig,
    video: { ...currentConfig.video, ...(newConfig.video || {}) },
    buffer: { ...currentConfig.buffer, ...(newConfig.buffer || {}) },
    capture: { ...currentConfig.capture, ...(newConfig.capture || {}) },
    autoCapture: { ...currentConfig.autoCapture, ...(newConfig.autoCapture || {}) }
  };
  fs.writeFileSync(configFile, JSON.stringify(currentConfig, null, 2), 'utf8');
  return currentConfig;
}
