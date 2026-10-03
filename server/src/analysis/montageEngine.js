import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getConfig } from '../config.js';
import { saveClip, getAllClips } from '../storage/clipDb.js';

export function createMontage(clipIds = [], title = 'Esports Highlight Montage') {
  const allClips = getAllClips();
  const selectedClips = allClips.filter(c => clipIds.includes(c.id) || (clipIds.length === 0 && (c.eventType === 'kill' || c.eventType === 'ace')));

  if (selectedClips.length === 0) {
    throw new Error('Montaj oluşturmak için en az 1 adet klip gereklidir.');
  }

  const config = getConfig();
  const montageId = `montage_${Date.now()}`;
  const outputFilename = `${montageId}.mp4`;
  const outputPath = path.join(config.paths.clipsDir, outputFilename);
  const concatFilePath = path.join(config.paths.tempBufferDir, `montage_list_${montageId}.txt`);

  // Write files list
  const validFiles = selectedClips.filter(c => fs.existsSync(c.filePath));
  if (validFiles.length === 0) {
    throw new Error('Seçilen kliplerin fiziksel video dosyaları bulunamadı.');
  }

  const listContent = validFiles.map(c => `file '${c.filePath.replace(/\\/g, '/')}'`).join('\n');
  fs.writeFileSync(concatFilePath, listContent, 'utf8');

  console.log(`[MontageEngine] Combining ${validFiles.length} clips into "${outputFilename}"...`);

  // Concatenate with fast copy or transcode
  try {
    execSync(`ffmpeg -y -f concat -safe 0 -i "${concatFilePath}" -c copy -movflags +faststart "${outputPath}"`);
  } catch (err) {
    console.warn('[MontageEngine] Direct copy concat failed, re-encoding smoothly:', err.message);
    const encoder = config.video.encoder || 'av1_nvenc';
    execSync(`ffmpeg -y -f concat -safe 0 -i "${concatFilePath}" -c:v ${encoder} -preset p4 -movflags +faststart "${outputPath}"`);
  }

  if (fs.existsSync(concatFilePath)) {
    fs.unlinkSync(concatFilePath);
  }

  const thumbFilename = `${montageId}.jpg`;
  const thumbPath = path.join(config.paths.clipsDir, thumbFilename);
  try {
    execSync(`ffmpeg -y -ss 00:00:01 -i "${outputPath}" -vframes 1 -q:v 2 "${thumbPath}"`);
  } catch (e) {
    console.warn('[MontageEngine] Could not create montage thumbnail:', e.message);
  }

  const totalDuration = validFiles.reduce((acc, c) => acc + (c.duration || 15), 0);
  const montageRecord = {
    id: montageId,
    title,
    game: validFiles[0]?.game || 'Mixed',
    eventType: 'montage',
    duration: totalDuration,
    resolution: config.video.resolution,
    fps: config.video.fps,
    encoder: config.video.encoder,
    fileSize: fs.existsSync(outputPath) ? fs.statSync(outputPath).size : 0,
    filePath: outputPath,
    videoUrl: `/media/clips/${outputFilename}`,
    thumbnailUrl: fs.existsSync(thumbPath) ? `/media/clips/${thumbFilename}` : null,
    createdAt: Date.now(),
    metadata: {
      isMontage: true,
      clipsCount: validFiles.length
    }
  };

  saveClip(montageRecord);
  return montageRecord;
}
