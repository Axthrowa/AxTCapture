import fs from 'fs';
import path from 'path';
import { replayBuffer } from '../capture/replayBuffer.js';
import { getConfig } from '../config.js';

let previousState = {
  kills: 0,
  roundKills: 0,
  roundKillHs: 0,
  deaths: 0,
  assists: 0,
  health: 100,
  round: 0,
  steamid: null
};

// Tracks death times to evaluate trades: "Did team trade your death within 3 seconds?"
let lastDeathInfo = null;

export function handleCs2GsiPayload(payload, broadcastFn) {
  if (!payload || !payload.player) return;

  const player = payload.player;
  const state = player.state || {};
  const matchStats = player.match_stats || {};
  const currentKills = matchStats.kills ?? state.kills ?? 0;
  const currentDeaths = matchStats.deaths ?? state.deaths ?? 0;
  const currentAssists = matchStats.assists ?? state.assists ?? 0;
  const currentRoundKills = state.round_kills ?? 0;
  const currentRoundKillHs = state.round_killhs ?? 0;
  const currentHealth = state.health ?? 100;
  const activeWeapon = player.weapons ? Object.values(player.weapons).find(w => w.state === 'active')?.name || 'weapon' : 'weapon';

  const cfg = getConfig().autoCapture.cs2;

  // 1. Check for KILL
  if (currentKills > previousState.kills || currentRoundKills > previousState.roundKills) {
    const isHeadshot = currentRoundKillHs > previousState.roundKillHs;
    const killCountInRound = currentRoundKills;
    const isAce = killCountInRound >= 5;

    console.log(`[CS2 GSI] 🎯 KILL detected! Round Kills: ${killCountInRound}, Headshot: ${isHeadshot}, Weapon: ${activeWeapon}`);

    if (cfg.enabled && (cfg.kill || (isAce && cfg.ace))) {
      const eventTitle = isAce ? `CS2 - 👑 ACE (5 Kills)!` : (isHeadshot ? `CS2 - 🎯 Headshot Kill (${activeWeapon})` : `CS2 - 💥 Kill (${activeWeapon})`);
      replayBuffer.sliceClip({
        game: 'Counter-Strike 2',
        eventType: isAce ? 'ace' : (isHeadshot ? 'headshot' : 'kill'),
        title: eventTitle,
        duration: isAce ? 25 : 18,
        metadata: {
          game: 'cs2',
          weapon: activeWeapon,
          headshot: isHeadshot,
          roundKills: killCountInRound,
          map: payload.map?.name || 'unknown',
          round: payload.map?.round || 0
        }
      });
    }

    if (broadcastFn) {
      broadcastFn({
        type: 'game_event',
        game: 'cs2',
        event: 'kill',
        headshot: isHeadshot,
        roundKills: killCountInRound,
        weapon: activeWeapon,
        timestamp: Date.now()
      });
    }
  }

  // 2. Check for DEATH & TRADE CALCULATION
  if (currentHealth === 0 && previousState.health > 0) {
    console.log(`[CS2 GSI] 💀 DEATH detected! Player died in round ${payload.map?.round || 0}`);
    lastDeathInfo = {
      timestamp: Date.now(),
      round: payload.map?.round || 0,
      traded: false
    };

    if (cfg.enabled && cfg.death) {
      replayBuffer.sliceClip({
        game: 'Counter-Strike 2',
        eventType: 'death',
        title: `CS2 - 💀 Death (Round ${payload.map?.round || 0})`,
        duration: 15,
        metadata: {
          game: 'cs2',
          map: payload.map?.name || 'unknown',
          round: payload.map?.round || 0,
          traded: false
        }
      });
    }

    if (broadcastFn) {
      broadcastFn({
        type: 'game_event',
        game: 'cs2',
        event: 'death',
        timestamp: Date.now()
      });
    }
  }

  // 3. Check for ASSIST
  if (currentAssists > previousState.assists) {
    console.log(`[CS2 GSI] 🤝 ASSIST detected! Total assists: ${currentAssists}`);
    if (cfg.enabled && cfg.assist) {
      replayBuffer.sliceClip({
        game: 'Counter-Strike 2',
        eventType: 'assist',
        title: `CS2 - 🤝 Assist (Round ${payload.map?.round || 0})`,
        duration: 15,
        metadata: {
          game: 'cs2',
          map: payload.map?.name || 'unknown',
          round: payload.map?.round || 0
        }
      });
    }
  }

  // Update tracking state
  previousState = {
    kills: currentKills,
    roundKills: currentRoundKills,
    roundKillHs: currentRoundKillHs,
    deaths: currentDeaths,
    assists: currentAssists,
    health: currentHealth,
    round: payload.map?.round || 0,
    steamid: player.steamid || previousState.steamid
  };
}

/**
 * 1-Click CS2 GSI Config Generator & Installer
 */
export function getCs2GsiConfigFileContent(port = 31337) {
  return `"AxTCapture Integration"
{
 "uri" "http://127.0.0.1:${port}/gsi/cs2"
 "timeout" "5.0"
 "buffer"  "0.1"
 "throttle" "0.1"
 "heartbeat" "30.0"
 "data"
 {
   "provider"            "1"
   "map"                 "1"
   "round"               "1"
   "player_id"           "1"
   "player_state"        "1"
   "player_weapons"      "1"
   "player_match_stats"  "1"
 }
}
`;
}

export function autoInstallCs2Config() {
  const commonSteamPaths = [
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
    'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
    'E:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg',
    'F:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg'
  ];

  const cfgContent = getCs2GsiConfigFileContent();
  const installedPaths = [];

  for (const p of commonSteamPaths) {
    if (fs.existsSync(p)) {
      const targetFile = path.join(p, 'gamestate_integration_axt.cfg');
      fs.writeFileSync(targetFile, cfgContent, 'utf8');
      installedPaths.push(targetFile);
      console.log(`[CS2 GSI] Installed config to: ${targetFile}`);
    }
  }

  return installedPaths;
}
