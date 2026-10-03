import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getConfig } from '../config.js';
import { saveClip, getClipById } from '../storage/clipDb.js';

export function editAndExportClip(options = {}) {
  const {
    clipId,
    startTime = 0,
    endTime,
    speed = 1.0,           // 0.25, 0.5, 1.0, 2.0
    zoom = 1.0,            // 1.0 = none, 1.3 = 30% zoom in
    textOverlay = '',      // Meme / Caption text
    audioVolumes = { game: 100, mic: 100, discord: 100 },
    newTitle = ''
  } = options;

  const originalClip = getClipById(clipId);
  if (!originalClip || !fs.existsSync(originalClip.filePath)) {
    throw new Error('Orijinal klip dosyası bulunamadı.');
  }

  const config = getConfig();
  const exportId = `edited_${Date.now()}`;
  const outputFilename = `${exportId}.mp4`;
  const outputPath = path.join(config.paths.clipsDir, outputFilename);
  const encoder = config.video.encoder || 'av1_nvenc';

  console.log(`[VideoEditor] 🎬 Rendering edited clip: "${newTitle || originalClip.title}"...`);

  // Build FFmpeg video filters
  let videoFilters = [];

  // 1. Speed (Slow-mo)
  if (speed !== 1.0) {
    const ptsMultiplier = 1 / speed;
    videoFilters.push(`setpts=${ptsMultiplier}*PTS`);
  }

  // 2. Zoom (Digital zoom)
  if (zoom > 1.0) {
    videoFilters.push(`crop=in_w/${zoom}:in_h/${zoom},scale=1920:1080`);
  }

  // 3. Text / Meme Caption
  if (textOverlay && textOverlay.trim().length > 0) {
    const safeText = textOverlay.replace(/:/g, '\\:').replace(/'/g, '');
    videoFilters.push(`drawtext=text='${safeText}':fontcolor=white:fontsize=48:box=1:boxcolor=black@0.6:boxborderw=10:x=(w-text_w)/2:y=h-th-80`);
  }

  // Assemble FFmpeg command
  const inputDuration = endTime ? (endTime - startTime) : (originalClip.duration - startTime);
  let filterArg = videoFilters.length > 0 ? `-vf "${videoFilters.join(',')}"` : '';

  // Audio volume filter (Game + Mic balance)
  const masterVolume = (audioVolumes.game ?? 100) / 100;
  let audioArg = `-af "volume=${masterVolume}"`;

  try {
    const cmd = `ffmpeg -y -ss ${startTime} -t ${inputDuration} -i "${originalClip.filePath}" ${filterArg} ${audioArg} -c:v ${encoder} -preset p4 -cq 23 -c:a aac -movflags +faststart "${outputPath}"`;
    execSync(cmd);
  } catch (err) {
    console.warn('[VideoEditor] NVENC render error, falling back to universal h264:', err.message);
    const fallbackCmd = `ffmpeg -y -ss ${startTime} -t ${inputDuration} -i "${originalClip.filePath}" ${filterArg} -c:v libx264 -preset veryfast -c:a aac -movflags +faststart "${outputPath}"`;
    execSync(fallbackCmd);
  }

  // Thumbnail
  const thumbFilename = `${exportId}.jpg`;
  const thumbPath = path.join(config.paths.clipsDir, thumbFilename);
  try {
    execSync(`ffmpeg -y -ss 00:00:01 -i "${outputPath}" -vframes 1 -q:v 2 "${thumbPath}"`);
  } catch {}

  const finalDuration = speed !== 1.0 ? Math.round(inputDuration / speed) : Math.round(inputDuration);
  const fileSize = fs.existsSync(outputPath) ? fs.statSync(outputPath).size : 0;

  const editedRecord = {
    id: exportId,
    title: newTitle || `${originalClip.title} (Düzenlendi)`,
    game: originalClip.game,
    eventType: 'edited',
    duration: finalDuration,
    resolution: originalClip.resolution || '1920x1080',
    fps: originalClip.fps || 60,
    encoder,
    fileSize,
    filePath: outputPath,
    videoUrl: `/media/clips/${outputFilename}`,
    thumbnailUrl: fs.existsSync(thumbPath) ? `/media/clips/${thumbFilename}` : originalClip.thumbnailUrl,
    createdAt: Date.now(),
    metadata: {
      isEdited: true,
      originalClipId: clipId,
      speed,
      zoom,
      textOverlay
    }
  };

  saveClip(editedRecord);
  return editedRecord;
}
