import express from 'express';
import cors from 'cors';
import http from 'http';
import path from 'path';
import fs from 'fs';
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
const __dirname = getDirname();

// Ensure bundled bin/ (ffmpeg, etc.) is in process.env.PATH
const potentialBinDirs = [
  path.resolve(__dirname, '../../bin'),
  path.resolve(process.resourcesPath || '', 'bin'),
  path.resolve(__dirname, '../bin')
];
for (const bDir of potentialBinDirs) {
  if (fs.existsSync(bDir)) {
    process.env.PATH = `${bDir};${process.env.PATH}`;
  }
}

import { WebSocketServer, WebSocket } from 'ws';
import { getConfig, updateConfig } from './config.js';
import { detectGpuAndEncoders } from './capture/gpuDetector.js';
import { replayBuffer } from './capture/replayBuffer.js';
import { universalGameDetector } from './capture/universalGameDetector.js';
import { handleCs2GsiPayload, autoInstallCs2Config, getCs2GsiConfigFileContent } from './games/cs2Gsi.js';
import { lolClientWatcher } from './games/lolClient.js';
import { triggerManualClip } from './games/hotkeyService.js';
import { getAllClips, deleteClip, getClipById, saveMatch, getAllMatches } from './storage/clipDb.js';
import { computeEsportsMetrics } from './analysis/matchAnalytics.js';
import { createMontage } from './analysis/montageEngine.js';
import { takeScreenshot, getAllScreenshots, deleteScreenshot } from './capture/screenshotManager.js';
import { fullSessionRecorder, getAllSessions, deleteSession } from './capture/fullSessionRecorder.js';
import { editAndExportClip } from './analysis/videoEditor.js';
import { getMonitors, getSelectedMonitor } from './capture/monitorDetector.js';

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

app.use(cors());
app.use(express.json());

// Broadcast to all connected WebSocket clients
function broadcast(data) {
  const msg = JSON.stringify(data);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

// Hook broadcast to buffer and watchers
replayBuffer.setBroadcast(broadcast);
lolClientWatcher.setBroadcast(broadcast);

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({
    type: 'init',
    status: replayBuffer.getStatus(),
    gpu: detectGpuAndEncoders(),
    config: getConfig()
  }));
});

// ======================== REST API ROUTES ========================

// 1. Status & GPU Info
app.get('/api/status', (req, res) => {
  res.json({
    status: replayBuffer.getStatus(),
    gpu: detectGpuAndEncoders(),
    config: getConfig()
  });
});

// 2. Start / Stop Replay Buffer manually
app.post('/api/buffer/start', (req, res) => {
  const game = req.body.game || 'Manual Capture';
  replayBuffer.start(game);
  res.json({ success: true, status: replayBuffer.getStatus() });
});

app.post('/api/buffer/stop', (req, res) => {
  replayBuffer.stop();
  res.json({ success: true, status: replayBuffer.getStatus() });
});

// 3. Trigger Instant Clip (Manual Hotkey)
app.post('/api/trigger-clip', async (req, res) => {
  try {
    const clip = await triggerManualClip(req.body);
    res.json({ success: true, clip });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Clips Library
app.get('/api/clips', (req, res) => {
  const clips = getAllClips();
  res.json(clips);
});

app.get('/api/clips/:id', (req, res) => {
  const clip = getClipById(req.params.id);
  if (!clip) return res.status(404).json({ error: 'Clip not found' });
  res.json(clip);
});

app.delete('/api/clips/:id', (req, res) => {
  const ok = deleteClip(req.params.id);
  broadcast({ type: 'clip:deleted', id: req.params.id });
  res.json({ success: ok });
});

// 5. Esports Analytics & Matches
app.get('/api/matches', (req, res) => {
  const clips = getAllClips();
  let matches = getAllMatches();

  if (matches.length === 0 && clips.length > 0) {
    // Generate synthetic match summary from existing clips
    const cs2Clips = clips.filter(c => c.game.toLowerCase().includes('cs2') || c.game.toLowerCase().includes('counter-strike'));
    const metrics = computeEsportsMetrics(cs2Clips.map(c => ({
      type: c.eventType,
      headshot: c.metadata?.headshot,
      weapon: c.metadata?.weapon || 'AK-47',
      timestamp: c.createdAt
    })));

    matches = [{
      id: 'match_cs2_demo',
      game: 'Counter-Strike 2',
      mapName: 'de_mirage',
      date: new Date().toLocaleDateString('tr-TR'),
      result: '13 - 9 (Victory)',
      ...metrics,
      clipsCount: cs2Clips.length
    }];
  }

  res.json(matches);
});

app.get('/api/analytics', (req, res) => {
  const clips = getAllClips();
  const metrics = computeEsportsMetrics(clips.map(c => ({
    type: c.eventType,
    headshot: c.metadata?.headshot,
    weapon: c.metadata?.weapon,
    timestamp: c.createdAt
  })));
  res.json(metrics);
});

// 6. Create Smart Highlight Montage
app.post('/api/montage', (req, res) => {
  try {
    const { clipIds, title } = req.body;
    const montage = createMontage(clipIds, title);
    res.json({ success: true, montage });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 7. Settings
app.get('/api/settings', (req, res) => {
  res.json(getConfig());
});

app.post('/api/settings', (req, res) => {
  const updated = updateConfig(req.body);
  broadcast({ type: 'config:updated', config: updated });
  res.json(updated);
});

// 8. CS2 GSI Webhook (Valve Official Integration)
app.post('/gsi/cs2', (req, res) => {
  handleCs2GsiPayload(req.body, broadcast);
  res.status(200).send('OK');
});

// 9. CS2 1-Click Installer
app.post('/api/cs2/install-cfg', (req, res) => {
  try {
    const installed = autoInstallCs2Config();
    res.json({
      success: true,
      installedCount: installed.length,
      installedPaths: installed,
      manualContent: getCs2GsiConfigFileContent()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Simulate Game Event (For Testing Pipeline)
app.post('/api/simulate-event', async (req, res) => {
  const { game = 'cs2', event = 'kill', headshot = true, weapon = 'AK-47' } = req.body;

  let eventTitle = '';
  if (game === 'cs2') {
    eventTitle = headshot ? `CS2 - 🎯 Headshot Kill (${weapon})` : `CS2 - 💥 Kill (${weapon})`;
  } else if (game === 'lol') {
    eventTitle = `LoL - ⚔️ Champion Kill (Mid Lane)`;
  } else {
    eventTitle = `${game.toUpperCase()} - ⚡ Replay Highlight`;
  }

  const clip = await replayBuffer.sliceClip({
    game: game === 'cs2' ? 'Counter-Strike 2' : (game === 'lol' ? 'League of Legends' : 'VALORANT'),
    eventType: event,
    title: eventTitle,
    duration: 18,
    metadata: {
      headshot,
      weapon,
      simulated: true
    }
  });

  res.json({ success: true, clip });
});

// 10. Screenshots API (High-Res Instant Screenshots)
app.get('/api/screenshots', (req, res) => {
  res.json(getAllScreenshots());
});

app.post('/api/screenshots', async (req, res) => {
  try {
    const shot = await takeScreenshot(req.body);
    broadcast({ type: 'screenshot:taken', payload: shot });
    res.json({ success: true, screenshot: shot });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/screenshots/:id', (req, res) => {
  const ok = deleteScreenshot(req.params.id);
  broadcast({ type: 'screenshot:deleted', id: req.params.id });
  res.json({ success: ok });
});

// 11. Full Session Recording & Live Bookmarks API (Longplay)
app.get('/api/session/status', (req, res) => {
  res.json(fullSessionRecorder.getStatus());
});

app.get('/api/sessions', (req, res) => {
  res.json(getAllSessions());
});

app.post('/api/session/start', (req, res) => {
  const status = fullSessionRecorder.startSession(req.body);
  broadcast({ type: 'session:started', payload: status });
  res.json({ success: true, status });
});

app.post('/api/session/stop', (req, res) => {
  const saved = fullSessionRecorder.stopSession();
  broadcast({ type: 'session:stopped', payload: saved });
  res.json({ success: true, session: saved });
});

app.delete('/api/session/:id', (req, res) => {
  const ok = deleteSession(req.params.id);
  broadcast({ type: 'session:deleted', id: req.params.id });
  res.json({ success: ok });
});

app.post('/api/session/bookmark', (req, res) => {
  const bm = fullSessionRecorder.dropBookmark(req.body.label);
  broadcast({ type: 'session:bookmark', payload: bm });
  res.json({ success: true, bookmark: bm });
});

// 12. Video Editor API (Trim, Slow-Mo, Zoom, Memes & Multi-Track)
app.post('/api/editor/export', (req, res) => {
  try {
    const exported = editAndExportClip(req.body);
    broadcast({ type: 'clip:saved', payload: exported });
    res.json({ success: true, clip: exported });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 13. Stream Video Media with Range Requests (Silky smooth 60fps scrubbing)
app.get('/media/clips/:filename', (req, res) => {
  const config = getConfig();
  const filePath = path.join(config.paths.clipsDir, req.params.filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).send('File not found');
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range && filePath.endsWith('.mp4')) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunksize = (end - start) + 1;
    const file = fs.createReadStream(filePath, { start, end });
    const head = {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': 'video/mp4',
    };
    res.writeHead(206, head);
    file.pipe(res);
  } else {
    const head = {
      'Content-Length': fileSize,
      'Content-Type': filePath.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4',
    };
    res.writeHead(200, head);
    fs.createReadStream(filePath).pipe(res);
  }
});

app.get('/media/screenshots/:filename', (req, res) => {
  const screenshotsDir = path.join(getConfig().paths.clipsDir, '../screenshots');
  const filePath = path.join(screenshotsDir, req.params.filename);
  if (!fs.existsSync(filePath)) return res.status(404).send('Not found');
  res.sendFile(filePath);
});

app.get('/media/recordings/:filename', (req, res) => {
  const recordingsDir = path.join(getConfig().paths.clipsDir, '../recordings');
  const filePath = path.join(recordingsDir, req.params.filename);
  if (!fs.existsSync(filePath)) return res.status(404).send('Not found');
  res.sendFile(filePath);
});

// 12. Serve Client Built UI for Standalone App
const potentialClientDirs = [
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(process.resourcesPath || '', 'client/dist'),
  path.resolve(__dirname, '../client/dist')
];
const clientDist = potentialClientDirs.find(d => fs.existsSync(d));

if (clientDist) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/media') || req.path.startsWith('/gsi') || req.path.startsWith('/ws')) {
      return next();
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// 11. Universal Games API (Deduplicated Library, 2026+ Dynamic Engines & Running Process Scanner)
app.get('/api/games/supported', (req, res) => {
  res.json({
    games: universalGameDetector.getAllSupportedGames(),
    activeGame: universalGameDetector.activeGame,
    totalCount: universalGameDetector.getAllSupportedGames().length
  });
});

app.get('/api/games/running-processes', async (req, res) => {
  try {
    const candidates = await universalGameDetector.getRunningCandidates();
    res.json({ success: true, candidates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/games/custom', (req, res) => {
  const { process, name, category } = req.body;
  if (!process) return res.status(400).json({ error: 'Process name required (e.g. game.exe)' });
  const updated = universalGameDetector.addCustomGame(process, name, category);
  res.json({ success: true, customGames: updated });
});

// 12. Monitors & Dual-Screen Management API
app.get('/api/monitors', (req, res) => {
  const monitors = getMonitors();
  const selected = getSelectedMonitor();
  res.json({
    monitors,
    selected,
    selectedId: getConfig()?.capture?.monitorId || 'primary'
  });
});

app.post('/api/monitors/select', (req, res) => {
  const { monitorId } = req.body;
  const updated = updateConfig({
    capture: {
      ...(getConfig().capture || {}),
      monitorId: monitorId || 'primary'
    }
  });
  res.json({ 
    success: true, 
    config: updated, 
    selected: getSelectedMonitor(monitorId) 
  });
});

// ======================== START SERVER ========================
const PORT = getConfig().port || 38400;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n======================================================`);
  console.log(`🎮 AxTCapture Engine running on http://localhost:${PORT}`);
  console.log(`⚡ CS2 Valve GSI Receiver: http://localhost:31337/gsi/cs2`);
  console.log(`🚀 GPU: ${detectGpuAndEncoders().gpuName} | Encoder: ${detectGpuAndEncoders().optimalEncoder}`);
  console.log(`🛡️ Universal Game Support: 100+ Games + Custom Process Hook Active`);
  console.log(`======================================================\n`);

  // Start background watchers
  universalGameDetector.start(3500);
  universalGameDetector.onGameChange((ev) => {
    broadcast({ type: 'game_changed', ...ev });
  });
  lolClientWatcher.startPolling(800);
});
