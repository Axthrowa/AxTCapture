import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getConfig } from '../config.js';
import { detectGpuAndEncoders } from './gpuDetector.js';
import { universalGameDetector } from './universalGameDetector.js';
import { getFfmpegScreenCaptureArgs } from './monitorDetector.js';

const sessionsIndex = path.join(getConfig().paths.clipsDir, '../sessions_index.json');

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
    console.error('[SessionDb] Write error:', err.message);
  }
}

export function getAllSessions() {
  return readJsonSafe(sessionsIndex, []);
}

export function deleteSession(sessionId) {
  const all = getAllSessions();
  const index = all.findIndex(s => s.id === sessionId);
  if (index === -1) return false;
  const session = all[index];
  if (session.filePath && fs.existsSync(session.filePath)) {
    try {
      fs.unlinkSync(session.filePath);
      console.log(`[FullSessionRecorder] 🗑️ Video file unlinked: ${session.filePath}`);
    } catch (err) {
      console.warn('[FullSessionRecorder] File unlink error:', err.message);
    }
  }
  all.splice(index, 1);
  writeJsonSafe(sessionsIndex, all);
  console.log(`[FullSessionRecorder] 🗑️ Session removed from index: ${sessionId}`);
  return true;
}

class FullSessionRecorder {
  constructor() {
    this.isRecording = false;
    this.sessionStartTime = null;
    this.activeSessionId = null;
    this.activeGame = null;
    this.bookmarks = [];
    this.ffmpegProcess = null;
    this.currentOutputPath = null;
    this.activeSettings = {};
  }

  getStatus() {
    return {
      isRecording: this.isRecording,
      activeGame: this.activeGame,
      durationSeconds: this.isRecording && this.sessionStartTime ? Math.floor((Date.now() - this.sessionStartTime) / 1000) : 0,
      bookmarksCount: this.bookmarks.length,
      bookmarks: this.bookmarks,
      settings: this.activeSettings
    };
  }

  startSession(options = {}) {
    if (this.isRecording) return this.getStatus();

    const config = getConfig();
    const gpuInfo = detectGpuAndEncoders();
    
    // Configurable quality settings
    const encoder = options.encoder || config.session?.encoder || config.video?.encoder || gpuInfo.optimalEncoder || 'av1_nvenc';
    const fps = Number(options.fps || config.session?.fps || config.video?.fps || 60);
    const resolution = options.resolution || config.session?.resolution || config.video?.resolution || '2560x1440';
    const bitrate = options.bitrate || config.session?.bitrate || config.video?.bitrate || '30M';
    const cq = Number(options.cq || config.session?.cq || config.video?.cq || 23);

    const recordingsDir = path.join(config.paths.clipsDir, '../recordings');
    if (!fs.existsSync(recordingsDir)) {
      fs.mkdirSync(recordingsDir, { recursive: true });
    }

    this.activeSessionId = `session_${Date.now()}`;
    const filename = `${this.activeSessionId}.mp4`;
    this.currentOutputPath = path.join(recordingsDir, filename);
    this.activeGame = options.game || universalGameDetector.activeGame?.name || 'Full PC Game Session';
    this.sessionStartTime = Date.now();
    this.bookmarks = [];
    this.isRecording = true;

    const { monitor, inputArgs } = getFfmpegScreenCaptureArgs(fps, options.monitorId);
    this.activeMonitor = monitor;

    const targetRes = resolution === 'native' ? monitor.videoSize : resolution;
    this.activeSettings = {
      encoder,
      fps,
      resolution: targetRes,
      bitrate,
      cq,
      monitor: monitor.name
    };

    console.log(`[FullSessionRecorder] 🔴 Starting Full Session Recording on ${monitor.name} [${targetRes} @ ${fps} FPS, ${bitrate}, ${encoder}, CQ ${cq}]: ${filename}...`);

    const videoFilters = [];
    if (resolution !== 'native' && targetRes !== monitor.videoSize) {
      const [w, h] = targetRes.split('x');
      if (w && h) {
        videoFilters.push(`scale=${w}:${h}`);
      }
    }

    const args = [
      '-y',
      ...inputArgs,
      ...(videoFilters.length > 0 ? ['-vf', videoFilters.join(',')] : []),
      '-pix_fmt', 'yuv420p',
      '-c:v', encoder,
      '-preset', 'p4',
      '-rc', 'constqp',
      '-qp', String(cq),
      '-b:v', bitrate,
      '-movflags', '+frag_keyframe+empty_moov+faststart', // Crash-safe MP4 container!
      this.currentOutputPath
    ];

    try {
      this.ffmpegProcess = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.ffmpegProcess.on('close', (code) => {
        console.log(`[FullSessionRecorder] Session recording ended with code ${code}`);
      });
      this.ffmpegProcess.on('error', (err) => {
        console.error('[FullSessionRecorder] FFmpeg spawn error:', err.message);
        this.isRecording = false;
      });
    } catch (err) {
      console.error('[FullSessionRecorder] Spawn error:', err.message);
      this.isRecording = false;
    }

    return this.getStatus();
  }

  dropBookmark(label = 'Önemli An (Bookmark)') {
    if (!this.isRecording) return null;
    const timeOffset = Math.floor((Date.now() - this.sessionStartTime) / 1000);
    const bookmark = {
      id: `bm_${Date.now()}`,
      timeSeconds: timeOffset,
      label: `${label} (${Math.floor(timeOffset / 60)}:${(timeOffset % 60).toString().padStart(2, '0')})`,
      createdAt: Date.now()
    };
    this.bookmarks.push(bookmark);
    console.log(`[FullSessionRecorder] 🔖 Bookmark dropped at ${timeOffset}s: ${label}`);
    return bookmark;
  }

  stopSession() {
    if (!this.isRecording) return null;

    if (this.ffmpegProcess) {
      this.ffmpegProcess.kill('SIGTERM');
      this.ffmpegProcess = null;
    }

    const durationSeconds = Math.floor((Date.now() - this.sessionStartTime) / 1000);
    this.isRecording = false;

    const fileSize = fs.existsSync(this.currentOutputPath) ? fs.statSync(this.currentOutputPath).size : 0;
    const filename = path.basename(this.currentOutputPath);

    const sessionRecord = {
      id: this.activeSessionId,
      title: `${this.activeGame} - Tam Oturum Kaydı`,
      game: this.activeGame,
      monitor: this.activeMonitor?.name || 'Birincil Oyun Ekranı',
      duration: durationSeconds,
      fileSize,
      filePath: this.currentOutputPath,
      videoUrl: `/media/recordings/${filename}`,
      bookmarks: this.bookmarks,
      settings: this.activeSettings,
      resolution: this.activeSettings.resolution || '2560x1440',
      fps: this.activeSettings.fps || 60,
      bitrate: this.activeSettings.bitrate || '30M',
      encoder: this.activeSettings.encoder || 'av1_nvenc',
      createdAt: this.sessionStartTime
    };

    const all = getAllSessions();
    all.unshift(sessionRecord);
    writeJsonSafe(sessionsIndex, all);

    console.log(`[FullSessionRecorder] ✅ Session saved: ${filename} (${durationSeconds}s, ${(fileSize / 1024 / 1024).toFixed(1)} MB, ${sessionRecord.resolution} @ ${sessionRecord.fps}FPS)`);
    return sessionRecord;
  }
}

export const fullSessionRecorder = new FullSessionRecorder();
