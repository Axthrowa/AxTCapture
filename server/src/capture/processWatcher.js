import { exec } from 'child_process';
import { replayBuffer } from './replayBuffer.js';

const KNOWN_GAMES = [
  { processName: 'cs2.exe', name: 'Counter-Strike 2', id: 'cs2' },
  { processName: 'League of Legends.exe', name: 'League of Legends', id: 'lol' },
  { processName: 'VALORANT-Win64-Shipping.exe', name: 'VALORANT', id: 'valorant' },
  { processName: 'VALORANT.exe', name: 'VALORANT', id: 'valorant' },
  { processName: 'dota2.exe', name: 'Dota 2', id: 'dota2' },
  { processName: 'FortniteClient-Win64-Shipping.exe', name: 'Fortnite', id: 'fortnite' },
  { processName: 'r5apex.exe', name: 'Apex Legends', id: 'apex' },
  { processName: 'Overwatch.exe', name: 'Overwatch 2', id: 'overwatch' }
];

class ProcessWatcher {
  constructor() {
    this.intervalId = null;
    this.activeGame = null;
    this.listeners = [];
  }

  onGameChange(callback) {
    this.listeners.push(callback);
  }

  notify(game) {
    for (const cb of this.listeners) {
      cb(game);
    }
  }

  start(intervalMs = 4000) {
    if (this.intervalId) return;

    this.check();
    this.intervalId = setInterval(() => {
      this.check();
    }, intervalMs);

    console.log('[ProcessWatcher] Active game watcher started (monitoring CS2, LoL, Valorant, Apex)...');
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  check() {
    exec('tasklist /fo csv /nh', (err, stdout) => {
      if (err) return;

      const lower = stdout.toLowerCase();
      let detectedGame = null;

      for (const game of KNOWN_GAMES) {
        if (lower.includes(game.processName.toLowerCase())) {
          detectedGame = game;
          break;
        }
      }

      if (detectedGame && (!this.activeGame || this.activeGame.id !== detectedGame.id)) {
        console.log(`[ProcessWatcher] 🎮 Game detected: ${detectedGame.name} (${detectedGame.processName})`);
        this.activeGame = detectedGame;
        replayBuffer.start(detectedGame.name);
        this.notify({ status: 'running', game: detectedGame });
      } else if (!detectedGame && this.activeGame) {
        console.log(`[ProcessWatcher] 🛑 Game closed: ${this.activeGame.name}`);
        const closed = this.activeGame;
        this.activeGame = null;
        replayBuffer.stop();
        this.notify({ status: 'stopped', game: closed });
      }
    });
  }
}

export const processWatcher = new ProcessWatcher();
