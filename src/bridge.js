// Arayüzün Rust ile konuşurken biçim çevirdiği yer. Çeviri istemeyen komutlar doğrudan `call` ile çağrılır.
import { call, fileUrl } from './lib/desktop';
import { matchView, rustSettings, statusView, toClip, uiConfig } from './lib/view';

export const uiClip = (raw) => toClip(raw, fileUrl);

const settings = async () => (await call('status')).settings;

/** Son okunan ayarların yalnızca verilen alanlarını değiştirir. */
async function patchSettings(change) {
  const now = await settings();
  await call('save_settings', { settings: { ...now, ...change(now) } });
}

// Durum olayı yalnızca canlı kısmı taşır; ayarlar ve ffmpeg bilgisi son okunandan tamamlanır.
let last = {};
function remember(state) {
  last = state;
  return statusView(state);
}

export const api = {
  /** Kütüphane, ekran görüntüleri, maçlar, durum ve ayarlar tek istekte. */
  async library() {
    const state = await call('snapshot');
    const missing = new Set(state.missing || []);
    const all = (state.clips || []).map((c) => ({ ...uiClip(c), missing: missing.has(c.id) }));
    return {
      status: remember(state),
      config: uiConfig(state.settings),
      clips: all.filter((c) => c.kind !== 'screenshot'),
      shots: all.filter((c) => c.kind === 'screenshot'),
      matches: (state.matches || []).map(matchView),
    };
  },
  status: async () => remember(await call('status')),
  /** `live` olayının yükünden durum. */
  live: (live) => statusView({ ...last, live }),

  config: async () => uiConfig(await settings()),
  async saveConfig(config) {
    // Kopyalanır: kaydedilen ayar, sayfadaki düzenlenen nesneyle aynı dizileri paylaşmasın.
    const next = rustSettings(JSON.parse(JSON.stringify(config)), await settings());
    await call('save_settings', { settings: next });
    return uiConfig(next);
  },

  screenshot: async () => uiClip(await call('take_screenshot')),
  montage: async (ids, title) => uiClip(await call('make_montage', { ids, title })),

  async monitors() {
    const [monitors, now] = await Promise.all([call('list_monitors'), settings()]);
    const selected = monitors.find((m) => m.index === (now.monitorIndex || 0)) || monitors.find((m) => m.isPrimary) || monitors[0];
    return { monitors, selected };
  },
  selectMonitor: (index) => patchSettings(() => ({ monitorIndex: index })),

  addGame: (process, name) => patchSettings(({ extraGames = [] }) => ({
    extraGames: extraGames.some((g) => g.process.toLowerCase() === process.toLowerCase()) ? extraGames : [...extraGames, { process, name }],
  })),
};
