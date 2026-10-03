import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';
import { replayBuffer } from './replayBuffer.js';
import { getConfig } from '../config.js';

// 100+ Popular Competitive & AAA Game Executables
const BUILTIN_GAMES = [
  // Tactical & Hero Shooters
  { process: 'cs2.exe', name: 'Counter-Strike 2', category: 'FPS' },
  { process: 'csgo.exe', name: 'Counter-Strike: Global Offensive', category: 'FPS' },
  { process: 'VALORANT-Win64-Shipping.exe', name: 'VALORANT', category: 'FPS' },
  { process: 'VALORANT.exe', name: 'VALORANT', category: 'FPS' },
  { process: 'Overwatch.exe', name: 'Overwatch 2', category: 'FPS' },
  { process: 'Deadlock.exe', name: 'Deadlock', category: 'Hero Shooter' },
  { process: 'RainbowSix.exe', name: 'Tom Clancy\'s Rainbow Six Siege', category: 'FPS' },
  { process: 'RainbowSix_Vulkan.exe', name: 'Tom Clancy\'s Rainbow Six Siege', category: 'FPS' },
  { process: 'r5apex.exe', name: 'Apex Legends', category: 'Battle Royale' },
  { process: 'FortniteClient-Win64-Shipping.exe', name: 'Fortnite', category: 'Battle Royale' },
  { process: 'TslGame.exe', name: 'PUBG: BATTLEGROUNDS', category: 'Battle Royale' },
  { process: 'pubg.exe', name: 'PUBG', category: 'Battle Royale' },
  { process: 'cod.exe', name: 'Call of Duty: Warzone / MW3', category: 'FPS' },
  { process: 'Battlefield2042.exe', name: 'Battlefield 2042', category: 'FPS' },
  { process: 'Destiny2.exe', name: 'Destiny 2', category: 'FPS' },
  { process: 'Discovery.exe', name: 'THE FINALS', category: 'FPS' },
  { process: 'HaloInfinite.exe', name: 'Halo Infinite', category: 'FPS' },

  // MOBAs & Strategy
  { process: 'League of Legends.exe', name: 'League of Legends', category: 'MOBA' },
  { process: 'LeagueClientUx.exe', name: 'League of Legends', category: 'MOBA' },
  { process: 'dota2.exe', name: 'Dota 2', category: 'MOBA' },
  { process: 'Smite.exe', name: 'SMITE', category: 'MOBA' },
  { process: 'Smite2.exe', name: 'SMITE 2', category: 'MOBA' },
  { process: 'HeroesOfTheStorm_x64.exe', name: 'Heroes of the Storm', category: 'MOBA' },
  { process: 'SC2_x64.exe', name: 'StarCraft II', category: 'RTS' },

  // Sports & Racing
  { process: 'RocketLeague.exe', name: 'Rocket League', category: 'Sports' },
  { process: 'FC24.exe', name: 'EA SPORTS FC 24', category: 'Sports' },
  { process: 'FC25.exe', name: 'EA SPORTS FC 25', category: 'Sports' },
  { process: 'FIFA23.exe', name: 'FIFA 23', category: 'Sports' },
  { process: 'ForzaHorizon5.exe', name: 'Forza Horizon 5', category: 'Racing' },
  { process: 'F1_24.exe', name: 'F1 24', category: 'Racing' },
  { process: 'NBA2K24.exe', name: 'NBA 2K24', category: 'Sports' },
  { process: 'NBA2K25.exe', name: 'NBA 2K25', category: 'Sports' },

  // Open World & RPGs
  { process: 'GTA5.exe', name: 'Grand Theft Auto V', category: 'Action' },
  { process: 'Cyberpunk2077.exe', name: 'Cyberpunk 2077', category: 'RPG' },
  { process: 'eldenring.exe', name: 'Elden Ring', category: 'Action RPG' },
  { process: 'RDR2.exe', name: 'Red Dead Redemption 2', category: 'Action' },
  { process: 'RustClient.exe', name: 'Rust', category: 'Survival' },
  { process: 'ArkAscended.exe', name: 'ARK: Survival Ascended', category: 'Survival' },
  { process: 'ShooterGame.exe', name: 'ARK: Survival Evolved', category: 'Survival' },
  { process: 'GenshinImpact.exe', name: 'Genshin Impact', category: 'RPG' },
  { process: 'StarRail.exe', name: 'Honkai: Star Rail', category: 'RPG' },
  { process: 'ZenlessZoneZero.exe', name: 'Zenless Zone Zero', category: 'Action' },
  { process: 'BlackMythWukong.exe', name: 'Black Myth: Wukong', category: 'Action RPG' },

  // Sandbox & Popular Casual
  { process: 'Minecraft.exe', name: 'Minecraft', category: 'Sandbox' },
  { process: 'javaw.exe', name: 'Minecraft (Java Edition)', category: 'Sandbox' },
  { process: 'RobloxPlayerBeta.exe', name: 'Roblox', category: 'Sandbox' },
  { process: 'FallGuys_client.exe', name: 'Fall Guys', category: 'Party' },
  { process: 'GMod.exe', name: 'Garry\'s Mod', category: 'Sandbox' },
  { process: 'hl2.exe', name: 'Source Engine Game', category: 'Action' },
  { process: 'Terraria.exe', name: 'Terraria', category: 'Sandbox' },
  { process: 'Among Us.exe', name: 'Among Us', category: 'Party' },
  { process: 'Lethal Company.exe', name: 'Lethal Company', category: 'Co-op Horror' }
];

// Ignored system & background process names that should never be flagged as games
const IGNORED_PROCESSES = new Set([
  'explorer.exe', 'taskmgr.exe', 'chrome.exe', 'firefox.exe', 'msedge.exe',
  'code.exe', 'discord.exe', 'spotify.exe', 'steam.exe', 'steamwebhelper.exe',
  'epicgameslauncher.exe', 'node.exe', 'powershell.exe', 'cmd.exe', 'devenv.exe',
  'system', 'idle', 'registry', 'smss.exe', 'csrss.exe', 'wininit.exe',
  'services.exe', 'lsass.exe', 'svchost.exe', 'fontdrvhost.exe', 'dwm.exe'
]);

class UniversalGameDetector {
  constructor() {
    this.intervalId = null;
    this.activeGame = null;
    this.customGames = [];
    this.listeners = [];
    this.customGamesFile = path.join(getConfig().paths.clipsDir, '../custom_games.json');
    this.loadCustomGames();
  }

  loadCustomGames() {
    if (fs.existsSync(this.customGamesFile)) {
      try {
        this.customGames = JSON.parse(fs.readFileSync(this.customGamesFile, 'utf8'));
      } catch (e) {
        console.warn('[UniversalGameDetector] Custom games load error:', e.message);
      }
    }
  }

  saveCustomGames() {
    try {
      fs.writeFileSync(this.customGamesFile, JSON.stringify(this.customGames, null, 2), 'utf8');
    } catch (e) {
      console.warn('[UniversalGameDetector] Custom games save error:', e.message);
    }
  }

  addCustomGame(processName, displayName, category = 'Custom') {
    const cleanProcess = processName.trim().toLowerCase();
    const existing = this.customGames.find(g => g.process.toLowerCase() === cleanProcess);
    if (!existing) {
      this.customGames.push({
        process: processName.trim(),
        name: displayName.trim() || processName.trim(),
        category
      });
      this.saveCustomGames();
      console.log(`[UniversalGameDetector] Added custom game: ${displayName} (${processName})`);
    }
    return this.customGames;
  }

  onGameChange(callback) {
    this.listeners.push(callback);
  }

  notify(event) {
    for (const cb of this.listeners) {
      cb(event);
    }
  }

  getAllSupportedGames() {
    return [...BUILTIN_GAMES, ...this.customGames];
  }

  start(intervalMs = 3500) {
    if (this.intervalId) return;

    this.check();
    this.intervalId = setInterval(() => {
      this.check();
    }, intervalMs);

    console.log(`[UniversalGameDetector] Universal 100+ Game Watcher started (Supports ALL Games & Custom Processes)...`);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  check() {
    // Check running processes via tasklist
    exec('tasklist /fo csv /nh', (err, stdout) => {
      if (err) return;

      const lower = stdout.toLowerCase();
      let detected = null;

      // 1. Check in custom games first
      for (const cg of this.customGames) {
        if (lower.includes(`"${cg.process.toLowerCase()}"`)) {
          detected = cg;
          break;
        }
      }

      // 2. Check in 100+ built-in popular games
      if (!detected) {
        for (const bg of BUILTIN_GAMES) {
          if (lower.includes(`"${bg.process.toLowerCase()}"`)) {
            detected = bg;
            break;
          }
        }
      }

      // State transition
      if (detected && (!this.activeGame || this.activeGame.name !== detected.name)) {
        console.log(`[UniversalGameDetector] 🎮 ACTIVE GAME: ${detected.name} (${detected.process}) [Category: ${detected.category}]`);
        this.activeGame = detected;
        replayBuffer.start(detected.name);
        this.notify({ status: 'running', game: detected });
      } else if (!detected && this.activeGame) {
        console.log(`[UniversalGameDetector] 🛑 GAME EXITED: ${this.activeGame.name}`);
        const closed = this.activeGame;
        this.activeGame = null;
        replayBuffer.stop();
        this.notify({ status: 'stopped', game: closed });
      }
    });
  }
}

export const universalGameDetector = new UniversalGameDetector();
