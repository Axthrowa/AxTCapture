import { replayBuffer } from '../capture/replayBuffer.js';

export function triggerManualClip(options = {}) {
  const duration = options.duration || 30;
  const game = options.game || replayBuffer.activeGame || 'General';
  console.log(`[Hotkey] ⚡ Manual instant clip triggered! (${duration}s, Game: ${game})`);

  return replayBuffer.sliceClip({
    game,
    eventType: 'manual',
    title: `${game} - ⚡ Replay Clip`,
    duration,
    metadata: {
      source: 'hotkey',
      manual: true
    }
  });
}
