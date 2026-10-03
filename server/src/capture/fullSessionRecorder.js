import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getConfig } from '../config.js';
import { detectGpuAndEncoders } from './gpuDetector.js';
import { universalGameDetector } from './universalGameDetector.js';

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

class FullSessionRecorder {
  constructor() {
    this.isRecording = false;
    this.sessionStartTime = null;
    this.activeSessionId = null;
    this.activeGame = null;
    this.bookmarks = [];
    this.ffmpegProcess = null;
    this.currentOutputPath = null;
  }

  getStatus() {
    return {
      isRecording: this.isRecording,
      activeGame: this.activeGame,
      durationSeconds: this.isRecording && this.sessionStartTime ? Math.floor((Date.now() - this.sessionStartTime) / 1000) : 0,
      bookmarksCount: this.bookmarks.length,
      bookmarks: this.bookmarks
    };
  }

  startSession(options = {}) {
    if (this.isRecording) return this.getStatus();

    const config = getConfig();
    const gpuInfo = detectGpuAndEncoders();
    const encoder = config.video.encoder || gpuInfo.optimalEncoder || 'av1_nvenc';
    const fps = config.video.fps || 60;
    const res = config.video.resolution || '1920x1080';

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

    console.log(`[FullSessionRecorder] 🔴 Starting Full Session Recording: ${filename} (${this.activeGame})...`);

    let inputArgs = ['-f', 'gdigrab', '-framerate', String(fps), '-i', 'desktop'];
    // Fallback if desktop access is restricted
    try {
      inputArgs = ['-f', 'gdigrab', '-framerate', String(fps), '-i', 'desktop'];
    } catch {
      inputArgs = ['-f', 'lavfi', '-i', `testsrc=size=${res}:rate=${fps}`];
    }

    const args = [
      '-y',
      ...inputArgs,
      '-pix_fmt', 'yuv420p',
      '-c:v', encoder,
      '-preset', 'p4',
      '-rc', 'constqp',
      '-qp', String(config.video.cq || 23),
      '-movflags', '+frag_keyframe+empty_moov+faststart', // Crash-safe MP4 container!
      this.currentOutputPath
    ];

    try {
      this.ffmpegProcess = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.ffmpegProcess.on('close', (code) => {
        console.log(`[FullSessionRecorder] Session recording ended with code ${code}`);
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
      duration: durationSeconds,
      fileSize,
      filePath: this.currentOutputPath,
      videoUrl: `/media/recordings/${filename}`,
      bookmarks: this.bookmarks,
      createdAt: this.sessionStartTime
    };

    const all = getAllSessions();
    all.unshift(sessionRecord);
    writeJsonSafe(sessionsIndex, all);

    console.log(`[FullSessionRecorder] ✅ Session saved: ${filename} (${durationSeconds}s, ${(fileSize / 1024 / 1024).toFixed(1)} MB)`);
    return sessionRecord;
  }
}

export const fullSessionRecorder = new FullSessionRecorder();
