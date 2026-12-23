import test from 'node:test';
import assert from 'node:assert/strict';
import { matchView, rustSettings, statusView, toClip, uiConfig } from './view.js';

const url = (path) => `asset:${path}`;
const settings = {
  resolution: '2560x1440', fps: 120, bitrateMbps: 45, cq: 20, encoder: 'hevc_nvenc', bufferSeconds: 90, preRollSeconds: 12, postRollSeconds: 4,
  clipSeconds: 45, outputDir: 'D:\\Klip', cleanupGb: 50, notifyOnClip: false, streamerMode: true, captureWithoutGame: false, setupDone: false,
  clipHotkeys: [{ hotkey: 'F6', seconds: 15 }], extraGames: [{ process: 'a.exe', name: 'A' }], uiScale: 1.25, monitorIndex: 1, autoKill: false,
};

test('ayarlar arayüze gidip değişmeden geri döner', () => {
  const back = rustSettings(uiConfig(settings), settings);
  for (const [key, value] of Object.entries(settings)) assert.deepEqual(back[key], value, key);
});

test('arayüzdeki değişiklik Rust ayarının adıyla yazılır; arayüzün bilmediği ayar korunur', () => {
  const config = uiConfig(settings);
  config.session.bitrate = '30M';
  config.clipOptions = { ...config.clipOptions, storageGb: 25, notifyClips: true, clipHotkeys: [{ hotkey: 'F6', seconds: 9999 }, { hotkey: '' }] };
  const next = rustSettings(config, settings);
  assert.deepEqual([next.bitrateMbps, next.cleanupGb, next.notifyOnClip, next.uiScale], [30, 25, true, 1.25]);
  assert.deepEqual(next.clipHotkeys, [{ hotkey: 'F6', seconds: 1200 }]);
});

test('klip dosya boyutuyla ve oynatılabilir adresle gösterilir', () => {
  const clip = toClip({ id: 'a', path: 'k.mp4', kind: 'clip', durationSecs: 12, sizeBytes: 5000, createdAt: '2026-12-01T10:00:00Z' }, url);
  assert.deepEqual([clip.videoUrl, clip.thumbnailUrl, clip.duration, clip.fileSize, clip.createdAt], ['asset:k.mp4', '', 12, 5000, Date.UTC(2026, 11, 1, 10)]);
  assert.equal(toClip({ path: 's.png', kind: 'screenshot' }, url).thumbnailUrl, 'asset:s.png');
});

test('canlı durum olayı son ayarlarla birleşir', () => {
  const live = { mode: 'session', game: 'VALORANT', sessionSeconds: 75, bookmarks: [{ seconds: 3 }] };
  const status = statusView({ settings, live, ffmpegProbe: { version: '8.1' } });
  assert.deepEqual(
    [status.isActive, status.mode, status.activeGame, status.sessionSeconds, status.bookmarks.length, status.bufferTargetSeconds, status.ffmpeg.version],
    [true, 'session', 'VALORANT', 75, 1, 90, '8.1'],
  );
  assert.equal(statusView({}).isActive, false);
});

test('maç satırında oranlar round sayısından, resmi veriler demodan gelir', () => {
  const raw = { id: 'm', kills: 20, deaths: 10, assists: 5, headshots: 8, endedAt: 'x', stats: { rounds: 20, damage: 1600, kastRounds: 15, result: 'win' } };
  const row = matchView(raw);
  assert.deepEqual([row.hs, row.adr, row.kast, row.kpr, row.result], [40, '80.0', 75, '1.00', 'Zafer']);
  const demo = { me: 'ben', rounds: 10, players: [{ steamId: 'ben', damage: 900, kastRounds: 9, multiKills: [1, 0, 0, 0, 0] }] };
  assert.equal(matchView({ ...raw, demo }).adr, '90.0');
});
