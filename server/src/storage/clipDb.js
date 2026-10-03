import fs from 'fs';
import path from 'path';
import { getConfig } from '../config.js';

const clipsFile = path.join(getConfig().paths.clipsDir, '../clips_index.json');
const matchesFile = path.join(getConfig().paths.clipsDir, '../matches_index.json');

function readJsonSafe(file, defaultValue = []) {
  if (!fs.existsSync(file)) return defaultValue;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`[ClipDb] Error reading ${file}:`, err.message);
    return defaultValue;
  }
}

function writeJsonSafe(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error(`[ClipDb] Error writing ${file}:`, err.message);
  }
}

export function getAllClips() {
  return readJsonSafe(clipsFile, []);
}

export function getClipById(id) {
  const clips = getAllClips();
  return clips.find(c => c.id === id) || null;
}

export function saveClip(clipData) {
  const clips = getAllClips();
  const existingIdx = clips.findIndex(c => c.id === clipData.id);
  if (existingIdx >= 0) {
    clips[existingIdx] = { ...clips[existingIdx], ...clipData, updatedAt: Date.now() };
  } else {
    clips.unshift({
      id: clipData.id || `clip_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: Date.now(),
      ...clipData
    });
  }
  writeJsonSafe(clipsFile, clips);
  return clipData;
}

export function deleteClip(id) {
  const clips = getAllClips();
  const clip = clips.find(c => c.id === id);
  if (clip && clip.filePath && fs.existsSync(clip.filePath)) {
    try {
      fs.unlinkSync(clip.filePath);
    } catch (e) {
      console.warn('[ClipDb] Could not delete physical clip file:', e.message);
    }
  }
  const filtered = clips.filter(c => c.id !== id);
  writeJsonSafe(clipsFile, filtered);
  return true;
}

export function getAllMatches() {
  return readJsonSafe(matchesFile, []);
}

export function saveMatch(matchData) {
  const matches = getAllMatches();
  const existingIdx = matches.findIndex(m => m.id === matchData.id);
  if (existingIdx >= 0) {
    matches[existingIdx] = { ...matches[existingIdx], ...matchData, updatedAt: Date.now() };
  } else {
    matches.unshift({
      id: matchData.id || `match_${Date.now()}`,
      createdAt: Date.now(),
      ...matchData
    });
  }
  writeJsonSafe(matchesFile, matches);
  return matchData;
}
