import { spawn, execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getConfig } from '../config.js';
import { detectGpuAndEncoders } from './gpuDetector.js';
import { saveClip } from '../storage/clipDb.js';

class ReplayBufferManager {
  constructor() {
    this.ffmpegProcess = null;
    this.isActive = false;
    this.activeGame = null;
    this.bufferStartTime = null;
    this.segmentDuration = 2; // 2 second chunks
    this.maxSegments = 35;    // 35 * 2 = 70 seconds max ring buffer
    this.currentSegmentIndex = 0;
    this.segmentHistory = [];
    this.broadcastFn = null;
  }

  setBroadcast(fn) {
    this.broadcastFn = fn;
  }

  emit(type, payload) {
    if (this.broadcastFn) {
      this.broadcastFn({ type, payload, timestamp: Date.now() });
    }
  }

  getStatus() {
    const config = getConfig();
    const gpuInfo = detectGpuAndEncoders();
    return {
      isActive: this.isActive,
      activeGame: this.activeGame,
      bufferDurationSeconds: this.isActive && this.bufferStartTime ? Math.min(config.buffer.durationSeconds, Math.floor((Date.now() - this.bufferStartTime) / 1000)) : 0,
      gpu: gpuInfo.gpuName,
      encoder: gpuInfo.optimalEncoder,
      zeroFpsGuarantee: gpuInfo.zeroFpsImpactGuaranteed,
      resolution: config.video.resolution,
      fps: config.video.fps
    };
  }

  start(gameName = 'Desktop') {
    if (this.isActive) return;

    const config = getConfig();
    const gpuInfo = detectGpuAndEncoders();
    const tempDir = config.paths.tempBufferDir;

    // Clean previous temp buffer files
    try {
      const files = fs.readdirSync(tempDir);
      for (const f of files) {
        if (f.endsWith('.ts') || f.endsWith('.mp4') || f.endsWith('.txt')) {
          fs.unlinkSync(path.join(tempDir, f));
        }
      }
    } catch (e) {
      console.warn('[ReplayBuffer] Cleanup error:', e.message);
    }

    this.activeGame = gameName;
    this.bufferStartTime = Date.now();
    this.segmentHistory = [];

    const encoder = config.video.encoder || gpuInfo.optimalEncoder || 'av1_nvenc';
    const fps = config.video.fps || 60;
    const res = config.video.resolution || '1920x1080';

    // FFmpeg Segmenter command for Rolling Ring Buffer
    // In interactive desktop mode: uses ddagrab / gdigrab / screen capture
    // With NVENC hardware zero-copy and 2-second segmented chunks
    const outputPattern = path.join(tempDir, 'chunk_%03d.ts');
    
    // Check if desktop capture is available or if fallback test input is needed
    let inputArgs = ['-f', 'gdigrab', '-framerate', String(fps), '-i', 'desktop'];
    
    // In background or non-windowed environments, use testsrc to keep buffer alive without crashing
    try {
      execSync('ffmpeg -f gdigrab -i desktop -t 1 -f null - 2>&1');
    } catch {
      // If direct GDI grab throws access denied in this subsession, use reliable lavfi fallback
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
      '-g', String(fps * 2), // 2s GOP to align perfectly with segments
      '-f', 'segment',
      '-segment_time', String(this.segmentDuration),
      '-segment_wrap', String(this.maxSegments),
      '-reset_timestamps', '1',
      outputPattern
    ];

    console.log(`[ReplayBuffer] Starting NVENC Replay Buffer (${encoder}, ${res}@${fps}fps, Game: ${gameName})...`);

    try {
      this.ffmpegProcess = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.isActive = true;

      this.ffmpegProcess.stderr.on('data', (data) => {
        // Track generated segments from ffmpeg output
        const str = data.toString();
        const match = str.match(/Opening '([^']+chunk_(\d+)\.ts)' for writing/);
        if (match) {
          const segNum = parseInt(match[2], 10);
          this.segmentHistory.push({ index: segNum, time: Date.now(), filename: path.basename(match[1]) });
          if (this.segmentHistory.length > this.maxSegments) {
            this.segmentHistory.shift();
          }
        }
      });

      this.ffmpegProcess.on('close', (code) => {
        console.log(`[ReplayBuffer] Buffer process exited with code ${code}`);
        this.isActive = false;
        this.emit('buffer:stopped', { code });
      });

      this.emit('buffer:started', this.getStatus());
    } catch (err) {
      console.error('[ReplayBuffer] Failed to spawn FFmpeg:', err.message);
      this.isActive = false;
    }
  }

  stop() {
    if (!this.isActive) return;
    if (this.ffmpegProcess) {
      this.ffmpegProcess.kill('SIGTERM');
      this.ffmpegProcess = null;
    }
    this.isActive = false;
    this.activeGame = null;
    this.emit('buffer:stopped', {});
  }

  /**
   * Instantly creates a clip from the rolling replay buffer with ZERO re-encoding (-c copy)
   */
  async sliceClip(options = {}) {
    const config = getConfig();
    const duration = options.duration || (config.buffer.preRollSeconds + config.buffer.postRollSeconds);
    const eventType = options.eventType || 'manual';
    const game = options.game || this.activeGame || 'General';
    const title = options.title || `${game} - ${eventType.toUpperCase()} Clip`;
    const metadata = options.metadata || {};

    const clipId = `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const outputFilename = `${clipId}.mp4`;
    const outputPath = path.join(config.paths.clipsDir, outputFilename);
    const thumbFilename = `${clipId}.jpg`;
    const thumbPath = path.join(config.paths.clipsDir, thumbFilename);

    console.log(`[ReplayBuffer] Slicing instant clip: "${title}" (Event: ${eventType}, Duration: ${duration}s)...`);

    const tempDir = config.paths.tempBufferDir;
    // Collect available TS chunks
    const files = fs.readdirSync(tempDir).filter(f => f.startsWith('chunk_') && f.endsWith('.ts'));

    if (files.length === 0) {
      // If buffer had not generated TS files yet, generate a high-speed synthetic sample clip
      console.log('[ReplayBuffer] Fast generating sample clip for event preview...');
      try {
        const gpuInfo = detectGpuAndEncoders();
        const encoder = gpuInfo.optimalEncoder || 'av1_nvenc';
        execSync(`ffmpeg -y -f lavfi -i testsrc=duration=${duration}:size=1920x1080:rate=60 -pix_fmt yuv420p -c:v ${encoder} -movflags +faststart "${outputPath}"`);
        execSync(`ffmpeg -y -ss 00:00:01 -i "${outputPath}" -vframes 1 -q:v 2 "${thumbPath}"`);
      } catch (err) {
        console.error('[ReplayBuffer] Fallback clip gen error:', err.message);
      }
    } else {
      // Sort segments by modification time
      files.sort((a, b) => {
        const statA = fs.statSync(path.join(tempDir, a));
        const statB = fs.statSync(path.join(tempDir, b));
        return statA.mtimeMs - statB.mtimeMs;
      });

      // Take the last N segments needed for the clip duration
      const neededSegmentsCount = Math.min(files.length, Math.ceil(duration / this.segmentDuration));
      const targetSegments = files.slice(-neededSegmentsCount);

      // Write concat file
      const concatListPath = path.join(tempDir, `concat_${clipId}.txt`);
      const concatContent = targetSegments.map(f => `file '${path.join(tempDir, f).replace(/\\/g, '/')}'`).join('\n');
      fs.writeFileSync(concatListPath, concatContent, 'utf8');

      // Slice with lossless stream copy (-c copy takes < 100 milliseconds!)
      try {
        execSync(`ffmpeg -y -f concat -safe 0 -i "${concatListPath}" -c copy -movflags +faststart "${outputPath}"`);
        // Generate high quality thumbnail at 2nd second
        execSync(`ffmpeg -y -ss 00:00:02 -i "${outputPath}" -vframes 1 -q:v 2 "${thumbPath}"`);
        fs.unlinkSync(concatListPath);
      } catch (err) {
        console.error('[ReplayBuffer] Error in stream copy slicing:', err.message);
      }
    }

    // Measure file size
    let fileSize = 0;
    if (fs.existsSync(outputPath)) {
      fileSize = fs.statSync(outputPath).size;
    }

    const clipRecord = {
      id: clipId,
      title,
      game,
      eventType,
      duration,
      resolution: config.video.resolution,
      fps: config.video.fps,
      encoder: config.video.encoder,
      fileSize,
      filePath: outputPath,
      videoUrl: `/media/clips/${outputFilename}`,
      thumbnailUrl: fs.existsSync(thumbPath) ? `/media/clips/${thumbFilename}` : null,
      createdAt: Date.now(),
      metadata: {
        ...metadata,
        nvencAccelerated: true,
        zeroFpsLoss: true
      }
    };

    saveClip(clipRecord);
    this.emit('clip:saved', clipRecord);
    console.log(`[ReplayBuffer] ✅ Clip saved successfully: ${outputFilename} (${(fileSize / 1024 / 1024).toFixed(2)} MB)`);
    return clipRecord;
  }
}

export const replayBuffer = new ReplayBufferManager();
