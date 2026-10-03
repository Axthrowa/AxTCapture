import https from 'https';
import { replayBuffer } from '../capture/replayBuffer.js';
import { getConfig } from '../config.js';

// Ignore Riot local self-signed SSL cert
const httpsAgent = new https.Agent({
  rejectUnauthorized: false
});

class LolClientWatcher {
  constructor() {
    this.intervalId = null;
    this.isGameActive = false;
    this.activePlayerName = null;
    this.processedEventIds = new Set();
    this.broadcastFn = null;
  }

  setBroadcast(fn) {
    this.broadcastFn = fn;
  }

  startPolling(intervalMs = 600) {
    if (this.intervalId) return;

    console.log('[LoL Live API] Riot Live Client Data API poller started (https://127.0.0.1:2999)...');
    this.intervalId = setInterval(() => {
      this.poll();
    }, intervalMs);
  }

  stopPolling() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.processedEventIds.clear();
    this.activePlayerName = null;
    this.isGameActive = false;
  }

  async poll() {
    try {
      const res = await fetch('https://127.0.0.1:2999/liveclientdata/allgamedata', {
        // @ts-ignore
        agent: httpsAgent,
        signal: AbortSignal.timeout(400)
      });

      if (!res.ok) return;
      const data = await res.json();

      if (!this.isGameActive) {
        this.isGameActive = true;
        this.activePlayerName = data.activePlayer?.summonerName || data.activePlayer?.riotIdGameName || null;
        console.log(`[LoL Live API] 🎮 LoL Match connected! Active Player: ${this.activePlayerName}`);
        replayBuffer.start('League of Legends');
      }

      this.processEvents(data.events?.Events || [], data);
    } catch {
      // Game not running or loading screen, silent ignore
      if (this.isGameActive) {
        this.isGameActive = false;
        console.log('[LoL Live API] LoL Match ended.');
      }
    }
  }

  processEvents(events, fullData) {
    const cfg = getConfig().autoCapture.lol;
    if (!cfg.enabled) return;

    for (const ev of events) {
      if (this.processedEventIds.has(ev.EventID)) continue;
      this.processedEventIds.add(ev.EventID);

      const eventName = ev.EventName;
      const killer = ev.KillerName;
      const victim = ev.VictimName;
      const assisters = ev.Assisters || [];

      // 1. CHAMPION KILL
      if (eventName === 'ChampionKill') {
        if (killer === this.activePlayerName) {
          // You killed someone!
          console.log(`[LoL Live API] ⚔️ KILL! You killed ${victim}`);
          if (cfg.kill) {
            replayBuffer.sliceClip({
              game: 'League of Legends',
              eventType: 'kill',
              title: `LoL - ⚔️ Kill on ${victim}`,
              duration: 20,
              metadata: {
                game: 'lol',
                victim,
                killer,
                eventTime: ev.EventTime
              }
            });
          }
        } else if (victim === this.activePlayerName) {
          // You died!
          console.log(`[LoL Live API] 💀 DEATH! Killed by ${killer}`);
          if (cfg.death) {
            replayBuffer.sliceClip({
              game: 'League of Legends',
              eventType: 'death',
              title: `LoL - 💀 Death to ${killer}`,
              duration: 16,
              metadata: {
                game: 'lol',
                killer,
                eventTime: ev.EventTime
              }
            });
          }
        } else if (assisters.includes(this.activePlayerName)) {
          // Assist!
          console.log(`[LoL Live API] 🤝 ASSIST on ${victim}`);
        }
      }

      // 2. MULTIKILL (Double, Triple, Quadra, PENTAKILL!)
      if (eventName === 'Multikill' && killer === this.activePlayerName) {
        const streakNames = { 2: 'Double Kill', 3: 'Triple Kill', 4: 'Quadra Kill', 5: 'PENTAKILL!' };
        const streakName = streakNames[ev.KillStreak] || `${ev.KillStreak}x Multikill`;
        console.log(`[LoL Live API] 🔥 MULTIKILL! ${streakName}`);
        
        replayBuffer.sliceClip({
          game: 'League of Legends',
          eventType: ev.KillStreak >= 5 ? 'ace' : 'multikill',
          title: `LoL - 🔥 ${streakName}!`,
          duration: 30,
          metadata: {
            game: 'lol',
            streak: ev.KillStreak,
            eventTime: ev.EventTime
          }
        });
      }

      // 3. BARON / DRAGON
      if ((eventName === 'BaronKill' || eventName === 'DragonKill') && (killer === this.activePlayerName || assisters.includes(this.activePlayerName))) {
        const objName = eventName === 'BaronKill' ? 'Baron Nashor' : (ev.DragonType ? `${ev.DragonType} Dragon` : 'Dragon');
        console.log(`[LoL Live API] 🐉 Objective Secured: ${objName}`);
        if (cfg.dragon || cfg.baron) {
          replayBuffer.sliceClip({
            game: 'League of Legends',
            eventType: 'objective',
            title: `LoL - 🐉 ${objName} Secured`,
            duration: 22,
            metadata: {
              game: 'lol',
              objective: objName,
              eventTime: ev.EventTime
            }
          });
        }
      }

      // 4. ACE
      if (eventName === 'Ace' && ev.AcingTeam === fullData.activePlayer?.team) {
        console.log(`[LoL Live API] 👑 ENEMY TEAM ACED!`);
        if (cfg.ace) {
          replayBuffer.sliceClip({
            game: 'League of Legends',
            eventType: 'ace',
            title: `LoL - 👑 ACE!`,
            duration: 25,
            metadata: {
              game: 'lol',
              eventTime: ev.EventTime
            }
          });
        }
      }
    }
  }
}

export const lolClientWatcher = new LolClientWatcher();
