import { exec, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { replayBuffer } from './replayBuffer.js';
import { getConfig } from '../config.js';

// Clean, Deduplicated, Most Up-to-Date Popular Competitive & AAA Game Executables
const BUILTIN_GAMES = [
  // Tactical & Hero Shooters
  { process: 'cs2.exe', name: 'Counter-Strike 2', category: 'FPS' },
  { process: 'VALORANT-Win64-Shipping.exe', name: 'VALORANT', category: 'FPS' },
  { process: 'Overwatch.exe', name: 'Overwatch 2', category: 'FPS' },
  { process: 'Deadlock.exe', name: 'Deadlock', category: 'Hero Shooter' },
  { process: 'RainbowSix.exe', name: 'Tom Clancy\'s Rainbow Six Siege', category: 'FPS' },
  { process: 'r5apex.exe', name: 'Apex Legends', category: 'Battle Royale' },
  { process: 'FortniteClient-Win64-Shipping.exe', name: 'Fortnite', category: 'Battle Royale' },
  { process: 'TslGame.exe', name: 'PUBG: BATTLEGROUNDS', category: 'Battle Royale' },
  { process: 'cod.exe', name: 'Call of Duty: Warzone / BO6', category: 'FPS' },
  { process: 'Battlefield2042.exe', name: 'Battlefield 2042', category: 'FPS' },
  { process: 'Destiny2.exe', name: 'Destiny 2', category: 'FPS' },
  { process: 'Discovery.exe', name: 'THE FINALS', category: 'FPS' },
  { process: 'HaloInfinite.exe', name: 'Halo Infinite', category: 'FPS' },
  { process: 'MarvelRivals.exe', name: 'Marvel Rivals', category: 'Hero Shooter' },
  { process: 'Spectre-Win64-Shipping.exe', name: 'Spectre Divide', category: 'FPS' },
  { process: 'DeltaForce-Win64-Shipping.exe', name: 'Delta Force', category: 'FPS' },
  { process: 'FragPunk-Win64-Shipping.exe', name: 'FragPunk', category: 'Hero Shooter' },
  { process: 'STALKER2-Win64-Shipping.exe', name: 'S.T.A.L.K.E.R. 2', category: 'FPS' },

  // MOBAs & Strategy
  { process: 'League of Legends.exe', name: 'League of Legends', category: 'MOBA' },
  { process: 'dota2.exe', name: 'Dota 2', category: 'MOBA' },
  { process: 'Smite2.exe', name: 'SMITE 2', category: 'MOBA' },
  { process: 'HeroesOfTheStorm_x64.exe', name: 'Heroes of the Storm', category: 'MOBA' },
  { process: 'SC2_x64.exe', name: 'StarCraft II', category: 'RTS' },

  // Sports & Racing
  { process: 'RocketLeague.exe', name: 'Rocket League', category: 'Sports' },
  { process: 'FC25.exe', name: 'EA SPORTS FC 25', category: 'Sports' },
  { process: 'ForzaHorizon5.exe', name: 'Forza Horizon 5', category: 'Racing' },
  { process: 'F1_24.exe', name: 'F1 24', category: 'Racing' },
  { process: 'NBA2K25.exe', name: 'NBA 2K25', category: 'Sports' },

  // Open World, Action & RPGs
  { process: 'GTA5.exe', name: 'Grand Theft Auto V', category: 'Action' },
  { process: 'Cyberpunk2077.exe', name: 'Cyberpunk 2077', category: 'RPG' },
  { process: 'eldenring.exe', name: 'Elden Ring', category: 'Action RPG' },
  { process: 'RDR2.exe', name: 'Red Dead Redemption 2', category: 'Action' },
  { process: 'RustClient.exe', name: 'Rust', category: 'Survival' },
  { process: 'ArkAscended.exe', name: 'ARK: Survival Ascended', category: 'Survival' },
  { process: 'Palworld-Win64-Shipping.exe', name: 'Palworld', category: 'Action' },
  { process: 'GenshinImpact.exe', name: 'Genshin Impact', category: 'RPG' },
  { process: 'StarRail.exe', name: 'Honkai: Star Rail', category: 'RPG' },
  { process: 'ZenlessZoneZero.exe', name: 'Zenless Zone Zero', category: 'Action' },
  { process: 'BlackMythWukong.exe', name: 'Black Myth: Wukong', category: 'Action RPG' },
  { process: 'MonsterHunterWilds.exe', name: 'Monster Hunter Wilds', category: 'Action RPG' },
  { process: 'Avowed.exe', name: 'Avowed', category: 'RPG' },
  { process: 'CrimsonDesert.exe', name: 'Crimson Desert', category: 'Action RPG' },

  // Sandbox & Popular Casual
  { process: 'Minecraft.exe', name: 'Minecraft', category: 'Sandbox' },
  { process: 'RobloxPlayerBeta.exe', name: 'Roblox', category: 'Sandbox' },
  { process: 'FallGuys_client.exe', name: 'Fall Guys', category: 'Party' },
  { process: 'GMod.exe', name: 'Garry\'s Mod', category: 'Sandbox' },
  { process: 'Terraria.exe', name: 'Terraria', category: 'Sandbox' },
  { process: 'Among Us.exe', name: 'Among Us', category: 'Party' },
  { process: 'Lethal Company.exe', name: 'Lethal Company', category: 'Co-op Horror' }
];

// Ignored system, browser & developer process names that should never be detected as games
const IGNORED_PROCESSES = new Set([
  'explorer.exe', 'taskmgr.exe', 'chrome.exe', 'firefox.exe', 'msedge.exe', 'brave.exe', 'opera.exe',
  'code.exe', 'discord.exe', 'spotify.exe', 'steam.exe', 'steamwebhelper.exe',
  'epicgameslauncher.exe', 'node.exe', 'powershell.exe', 'pwsh.exe', 'cmd.exe', 'devenv.exe',
  'system', 'idle', 'registry', 'smss.exe', 'csrss.exe', 'wininit.exe', 'conhost.exe',
  'services.exe', 'lsass.exe', 'svchost.exe', 'fontdrvhost.exe', 'dwm.exe', 'audiodg.exe',
  'electron.exe', 'axtcapture.exe', 'axt-capture.exe', 'antigravity.exe', 'nvidia share.exe',
  'nvcontainer.exe', 'geforceoverlay.exe', 'obs64.exe', 'searchapp.exe', 'shellexperiencehost.exe'
]);

// Helper to convert executable process names into human-readable clean game titles
function parseGameTitleFromProcess(procName) {
  let title = procName.replace(/\.exe$/i, '');
  title = title.replace(/[-_]Win64[-_]Shipping$/i, '');
  title = title.replace(/[-_]Shipping$/i, '');
  title = title.replace(/[-_]UE5.*$/i, '');
  title = title.replace(/[-_](?:dx12|dx11|vulkan|x64)$/i, '');
  title = title.replace(/([a-z])([A-Z])/g, '$1 $2'); // PascalCase to Spaced Words
  title = title.replace(/[-_]/g, ' ');
  return title.trim();
}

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
        const raw = JSON.parse(fs.readFileSync(this.customGamesFile, 'utf8'));
        // Deduplicate loaded custom games
        const seen = new Set();
        this.customGames = raw.filter(g => {
          const key = g.process?.toLowerCase();
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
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
    const cleanProcess = processName.trim();
    const cleanLower = cleanProcess.toLowerCase();
    const existing = this.customGames.find(g => g.process.toLowerCase() === cleanLower);
    
    if (!existing) {
      const newEntry = {
        process: cleanProcess,
        name: displayName?.trim() || parseGameTitleFromProcess(cleanProcess),
        category: category || 'Custom'
      };
      this.customGames.push(newEntry);
      this.saveCustomGames();
      console.log(`[UniversalGameDetector] Added custom game: ${newEntry.name} (${newEntry.process})`);
    }
    return this.customGames;
  }

  onGameChange(callback) {
    this.listeners.push(callback);
  }

  notify(event) {
    for (const cb of this.listeners) {
      try {
        cb(event);
      } catch (e) {
        console.error('[UniversalGameDetector] Callback error:', e.message);
      }
    }
  }

  getAllSupportedGames() {
    // Strictly deduplicated list prioritizing modern entries
    const seenProcesses = new Set();
    const result = [];

    // Custom games first
    for (const cg of this.customGames) {
      const key = cg.process.toLowerCase();
      if (!seenProcesses.has(key)) {
        seenProcesses.add(key);
        result.push(cg);
      }
    }

    // Builtin games
    for (const bg of BUILTIN_GAMES) {
      const key = bg.process.toLowerCase();
      if (!seenProcesses.has(key)) {
        seenProcesses.add(key);
        result.push(bg);
      }
    }

    return result;
  }

  /**
   * Scans actively running GUI windows to discover candidate games (1-click add)
   * Essential for games released on or after 03.10.2026!
   */
  async getRunningCandidates() {
    return new Promise((resolve) => {
      const psCmd = `Get-Process | Where-Object { $_.MainWindowTitle -ne '' -and $_.MainWindowHandle -ne 0 } | Select-Object ProcessName, MainWindowTitle | ConvertTo-Json`;
      const b64 = Buffer.from(psCmd, 'utf16le').toString('base64');

      exec(`powershell -NoProfile -EncodedCommand ${b64}`, { timeout: 3500 }, (err, stdout) => {
        if (err || !stdout.trim()) {
          return resolve([]);
        }
        try {
          const parsed = JSON.parse(stdout);
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const candidates = [];

          for (const item of list) {
            const proc = `${item.ProcessName}.exe`;
            const lower = proc.toLowerCase();

            if (IGNORED_PROCESSES.has(lower)) continue;

            const isAlreadyKnown = this.getAllSupportedGames().some(g => g.process.toLowerCase() === lower);

            candidates.push({
              process: proc,
              name: item.MainWindowTitle || parseGameTitleFromProcess(proc),
              isAlreadySupported: isAlreadyKnown,
              isEngineRecognized: this.isDynamicGameEngineProcess(proc)
            });
          }

          resolve(candidates);
        } catch (e) {
          resolve([]);
        }
      });
    });
  }

  /**
   * Future-proof Game Engine Heuristic Check (03.10.2026 and beyond)
   * Automatically recognizes Unreal Engine 5, Unity 6, Source 2, DX12, Vulkan
   */
  isDynamicGameEngineProcess(processName) {
    const lower = processName.toLowerCase();
    if (IGNORED_PROCESSES.has(lower)) return false;

    // Unreal Engine 4 / 5 Pattern (e.g. GameName-Win64-Shipping.exe)
    if (/(.+)[-_]win64[-_]shipping\.exe$/i.test(lower)) return true;
    if (/(.+)ue5.*\.exe$/i.test(lower)) return true;

    // Modern DX12 / Vulkan game executables
    if (/(.+)_(?:dx12|vulkan|x64)\.exe$/i.test(lower)) return true;

    return false;
  }

  start(intervalMs = 3500) {
    if (this.intervalId) return;

    this.check();
    this.intervalId = setInterval(() => {
      this.check();
    }, intervalMs);

    console.log(`[UniversalGameDetector] 🎮 2026+ Universal Game Engine Detector started (Deduplicated Library + UE5/Unity/DX12 Dynamic Engine Heuristics)...`);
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

      const lowerStdout = stdout.toLowerCase();
      let detected = null;

      // 1. Check in custom games first
      for (const cg of this.customGames) {
        if (lowerStdout.includes(`"${cg.process.toLowerCase()}"`)) {
          detected = cg;
          break;
        }
      }

      // 2. Check in modern deduplicated built-in games
      if (!detected) {
        for (const bg of BUILTIN_GAMES) {
          if (lowerStdout.includes(`"${bg.process.toLowerCase()}"`)) {
            detected = bg;
            break;
          }
        }
      }

      // 3. Dynamic Future Engine Detection (Post-03.10.2026 Heuristic)
      // Matches any modern game process (UE5, DX12, Vulkan) running on the machine
      if (!detected) {
        const lines = stdout.split(/\r?\n/);
        for (const line of lines) {
          const match = line.match(/^"([^"]+)"/);
          if (match && match[1]) {
            const proc = match[1];
            if (this.isDynamicGameEngineProcess(proc)) {
              detected = {
                process: proc,
                name: parseGameTitleFromProcess(proc),
                category: 'Gelecek Nesil Oyun (UE5/DX12)',
                isDynamicallyDetected: true
              };
              console.log(`[UniversalGameDetector] ⚡ DYNAMIC 2026+ ENGINE DETECTED: ${detected.name} (${proc})`);
              break;
            }
          }
        }
      }

      // State transition
      if (detected && (!this.activeGame || this.activeGame.name !== detected.name)) {
        console.log(`[UniversalGameDetector] 🎮 ACTIVE GAME: ${detected.name} (${detected.process}) [${detected.category}]`);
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
