export function computeEsportsMetrics(events = [], matchDurationSeconds = 0) {
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let headshots = 0;
  let tradedDeaths = 0;
  let clutches = 0;
  let aces = 0;

  const timelineEvents = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const timestamp = ev.timestamp || ev.eventTime || (i * 20);

    if (ev.type === 'kill' || ev.eventType === 'kill') {
      kills++;
      if (ev.headshot) headshots++;
      timelineEvents.push({
        id: `ev_${i}`,
        type: 'kill',
        timeSeconds: timestamp,
        title: ev.headshot ? `Headshot Kill (${ev.weapon || 'AK-47'})` : `Kill (${ev.weapon || 'Vandal'})`,
        weapon: ev.weapon,
        headshot: ev.headshot,
        badgeColor: '#10b981'
      });
    } else if (ev.type === 'death' || ev.eventType === 'death') {
      deaths++;
      // Check trade kill: did teammate kill within 3.5s?
      const wasTraded = events.slice(i + 1).some(nextEv => {
        const timeDiff = (nextEv.timestamp || nextEv.eventTime || 0) - timestamp;
        return (nextEv.type === 'kill' || nextEv.eventType === 'kill') && timeDiff > 0 && timeDiff <= 3.5;
      });
      if (wasTraded) tradedDeaths++;

      timelineEvents.push({
        id: `ev_${i}`,
        type: 'death',
        timeSeconds: timestamp,
        title: wasTraded ? 'Death (Traded by team ⚡)' : 'Death (Untraded ❌)',
        traded: wasTraded,
        badgeColor: '#ef4444'
      });
    } else if (ev.type === 'assist' || ev.eventType === 'assist') {
      assists++;
      timelineEvents.push({
        id: `ev_${i}`,
        type: 'assist',
        timeSeconds: timestamp,
        title: 'Assist',
        badgeColor: '#f59e0b'
      });
    } else if (ev.type === 'ace' || ev.eventType === 'ace') {
      aces++;
      timelineEvents.push({
        id: `ev_${i}`,
        type: 'ace',
        timeSeconds: timestamp,
        title: '👑 ACE Round!',
        badgeColor: '#eab308'
      });
    }
  }

  const kdRatio = deaths > 0 ? (kills / deaths).toFixed(2) : kills.toFixed(2);
  const headshotRate = kills > 0 ? Math.round((headshots / kills) * 100) : 0;
  const tradeRate = deaths > 0 ? Math.round((tradedDeaths / deaths) * 100) : 100;
  const impactRating = (Number(kdRatio) * 0.6 + (headshotRate / 100) * 0.4 + (aces * 0.5)).toFixed(2);

  return {
    kills,
    deaths,
    assists,
    headshots,
    kdRatio,
    headshotRate,
    tradeRate,
    tradedDeaths,
    aces,
    clutches,
    impactRating,
    timelineEvents: timelineEvents.sort((a, b) => a.timeSeconds - b.timeSeconds)
  };
}
