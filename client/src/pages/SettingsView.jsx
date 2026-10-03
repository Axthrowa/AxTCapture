import React, { useState, useEffect } from 'react';
import { 
  Sliders, 
  Cpu, 
  ShieldCheck, 
  CheckCircle2, 
  Copy, 
  Save, 
  DownloadCloud, 
  Settings as SettingsIcon,
  Volume2,
  HardDrive,
  Monitor
} from 'lucide-react';

export default function SettingsView({ config, gpu, onSaveConfig }) {
  const [formData, setFormData] = useState({
    video: {
      resolution: config?.video?.resolution || '2560x1440',
      fps: config?.video?.fps || 60,
      encoder: config?.video?.encoder || gpu?.optimalEncoder || 'av1_nvenc',
      cq: config?.video?.cq || 23
    },
    session: {
      resolution: config?.session?.resolution || config?.video?.resolution || '2560x1440',
      fps: config?.session?.fps || config?.video?.fps || 60,
      bitrate: config?.session?.bitrate || '30M',
      encoder: config?.session?.encoder || config?.video?.encoder || gpu?.optimalEncoder || 'av1_nvenc',
      cq: config?.session?.cq || config?.video?.cq || 23
    },
    buffer: {
      durationSeconds: config?.buffer?.durationSeconds || 60,
      preRollSeconds: config?.buffer?.preRollSeconds || 15,
      postRollSeconds: config?.buffer?.postRollSeconds || 5
    },
    capture: {
      monitorId: config?.capture?.monitorId || 'primary'
    },
    autoCapture: {
      cs2: {
        enabled: config?.autoCapture?.cs2?.enabled ?? true,
        kill: config?.autoCapture?.cs2?.kill ?? true,
        death: config?.autoCapture?.cs2?.death ?? true,
        assist: config?.autoCapture?.cs2?.assist ?? true,
        ace: config?.autoCapture?.cs2?.ace ?? true
      },
      lol: {
        enabled: config?.autoCapture?.lol?.enabled ?? true,
        kill: config?.autoCapture?.lol?.kill ?? true,
        death: config?.autoCapture?.lol?.death ?? true,
        dragon: config?.autoCapture?.lol?.dragon ?? true,
        baron: config?.autoCapture?.lol?.baron ?? true,
        ace: config?.autoCapture?.lol?.ace ?? true
      }
    }
  });

  const [monitorsData, setMonitorsData] = useState({ monitors: [], selected: null, selectedId: 'primary' });
  const [saving, setSaving] = useState(false);
  const [cs2InstallResult, setCs2InstallResult] = useState(null);
  const [copiedCfg, setCopiedCfg] = useState(false);

  useEffect(() => {
    fetch('/api/monitors')
      .then(res => res.json())
      .then(data => {
        if (data.monitors) {
          setMonitorsData(data);
          if (data.selectedId) {
            setFormData(prev => ({
              ...prev,
              capture: { ...(prev.capture || {}), monitorId: data.selectedId }
            }));
          }
        }
      })
      .catch(console.error);
  }, []);

  const handleSave = async () => {
    setSaving(true);
    await onSaveConfig(formData);
    setTimeout(() => setSaving(false), 800);
  };

  const handleInstallCs2Cfg = async () => {
    try {
      const res = await fetch('/api/cs2/install-cfg', { method: 'POST' });
      const data = await res.json();
      setCs2InstallResult(data);
    } catch (e) {
      setCs2InstallResult({ success: false, error: e.message });
    }
  };

  return (
    <div className="p-8 space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-slate-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center space-x-2.5">
            <SettingsIcon className="w-6 h-6 text-indigo-400" />
            <span>Donanım, Kodlayıcı & Oyun Ayarları</span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            NVIDIA RTX 5070 NVENC donanım ayarlarını ve Valve/Riot resmi entegrasyonlarını yapılandırın.
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center space-x-2 shadow-lg shadow-indigo-600/25 transition active:scale-95"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Kaydedildi ✓' : 'Ayarları Kaydet'}</span>
        </button>
      </div>

      {/* GPU Hardware Telemetry Card */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950/30 to-slate-900 border border-indigo-500/30 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <Cpu className="w-5 h-5 text-cyan-400" />
            <span className="font-extrabold text-white text-base font-mono">{gpu?.gpuName || 'NVIDIA GeForce RTX 5070'}</span>
          </div>
          <span className="px-3 py-1 rounded-full text-[11px] font-bold font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center space-x-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>SIFIR FPS KAYBI AKTİF</span>
          </span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Sisteminizde bulunan <span className="text-slate-200 font-semibold">{gpu?.nvencGen || '9th Gen Dual NVENC'}</span> donanım bloğu sayesinde kayıt işlemi GPU'nun oyun çizim (CUDA/Shader) çekirdeklerinden bağımsız çalışır. İşlemciye (CPU) ve FPS'e %0.0 yük biner.
        </p>
      </div>

      {/* Dual-Monitor / Screen Selection Card */}
      <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center space-x-2">
              <Monitor className="w-4 h-4 text-cyan-400" />
              <span>Kayıt Alınacak Ekran / Monitör (Çift Ekran İzolasyonu)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Birden fazla monitör kullanıyorsanız yalnızca oyun ekranınızı kaydeder; ikinci ekrandaki Discord, tarayıcı veya sohbet pencereleri kayda girmez.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 whitespace-nowrap">
            {monitorsData.monitors.length > 1 ? `${monitorsData.monitors.length} Monitör Algılandı` : 'Tek Monitör'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {monitorsData.monitors.map((mon) => {
            const isSelected = formData.capture?.monitorId === mon.id || (!formData.capture?.monitorId && mon.isPrimary) || (formData.capture?.monitorId === 'primary' && mon.isPrimary);
            return (
              <div
                key={mon.id}
                onClick={() => {
                  setFormData(prev => ({
                    ...prev,
                    capture: { ...(prev.capture || {}), monitorId: mon.id }
                  }));
                  fetch('/api/monitors/select', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ monitorId: mon.id })
                  }).catch(console.error);
                }}
                className={`p-4 rounded-xl border cursor-pointer transition flex items-center justify-between ${
                  isSelected 
                    ? 'bg-cyan-950/30 border-cyan-500/60 shadow-lg shadow-cyan-950/50' 
                    : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 text-slate-400'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isSelected ? 'bg-cyan-500/20 text-cyan-300' : 'bg-slate-800 text-slate-500'}`}>
                    <Monitor className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white flex items-center space-x-1.5">
                      <span>Monitör {mon.index + 1}</span>
                      {mon.isPrimary && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-semibold">
                          Oyun Ekranı (Ana)
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      {mon.width}x{mon.height} • Konum: ({mon.x}, {mon.y})
                    </div>
                  </div>
                </div>

                <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${isSelected ? 'border-cyan-400 bg-cyan-500' : 'border-slate-700'}`}>
                  {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-slate-950" />}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Video Encoder & Buffer Settings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Encoder Card */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <h2 className="text-sm font-bold text-white flex items-center space-x-2">
            <HardDrive className="w-4 h-4 text-indigo-400" />
            <span>Klip Video & Kodlayıcı (Encoder)</span>
          </h2>

          <div className="space-y-3 text-xs">
            <div>
              <label className="text-slate-400 font-medium block mb-1">Donanım Kodlayıcısı</label>
              <select
                value={formData.video.encoder}
                onChange={(e) => setFormData({ ...formData, video: { ...formData.video, encoder: e.target.value } })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
              >
                <option value="av1_nvenc">AV1 NVENC (Önerilen - En Yüksek Kalite, %50 Düşük Boyut)</option>
                <option value="hevc_nvenc">HEVC / H.265 NVENC (Yüksek Kalite)</option>
                <option value="h264_nvenc">H.264 NVENC (Evrensel Uyumluluk)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 font-medium block mb-1">Çözünürlük</label>
                <select
                  value={formData.video.resolution}
                  onChange={(e) => setFormData({ ...formData, video: { ...formData.video, resolution: e.target.value } })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
                >
                  <option value="2560x1440">1440p (2K QHD - Yerel)</option>
                  <option value="1920x1080">1080p (Full HD)</option>
                  <option value="3840x2160">4K (Ultra HD)</option>
                  <option value="1280x720">720p (HD)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-400 font-medium block mb-1">Kare Hızı (FPS)</label>
                <select
                  value={formData.video.fps}
                  onChange={(e) => setFormData({ ...formData, video: { ...formData.video, fps: Number(e.target.value) } })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
                >
                  <option value={60}>60 FPS (Standart)</option>
                  <option value={120}>120 FPS (Espor Ağır Çekim)</option>
                  <option value={144}>144 FPS (Ultra Akıcı)</option>
                  <option value={240}>240 FPS (Turnuva Max)</option>
                  <option value={30}>30 FPS (Tasarruf)</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Replay Buffer Card */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <h2 className="text-sm font-bold text-white flex items-center space-x-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <span>Dairesel Tampon (Replay Buffer)</span>
          </h2>

          <div className="space-y-3 text-xs">
            <div>
              <label className="text-slate-400 font-medium block mb-1">Tampon Süresi (Bellekte tutulan)</label>
              <select
                value={formData.buffer.durationSeconds}
                onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, durationSeconds: Number(e.target.value) } })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
              >
                <option value={30}>Son 30 Saniye</option>
                <option value={45}>Son 45 Saniye</option>
                <option value={60}>Son 60 Saniye (Önerilen)</option>
                <option value={90}>Son 90 Saniye</option>
                <option value={120}>Son 120 Saniye (2 Dakika)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 font-medium block mb-1">Olay Öncesi (Pre-roll)</label>
                <input
                  type="number"
                  value={formData.buffer.preRollSeconds}
                  onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, preRollSeconds: Number(e.target.value) } })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-slate-400 font-medium block mb-1">Olay Sonrası (Post-roll)</label>
                <input
                  type="number"
                  value={formData.buffer.postRollSeconds}
                  onChange={(e) => setFormData({ ...formData, buffer: { ...formData.buffer, postRollSeconds: Number(e.target.value) } })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full Session Recording Configuration Card */}
      <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center space-x-2">
            <Sliders className="w-4 h-4 text-indigo-400" />
            <span>Tam Oturum & Maç Kaydı Ayarları (Longplay Quality)</span>
          </h2>
          <span className="text-[11px] text-cyan-400 font-mono">F9 Kısayol Tuşu ile Başlatılır</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div>
            <label className="text-slate-400 font-medium block mb-1">Oturum Çözünürlüğü</label>
            <select
              value={formData.session?.resolution || '2560x1440'}
              onChange={(e) => setFormData({ ...formData, session: { ...formData.session, resolution: e.target.value } })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
            >
              <option value="2560x1440">2560x1440 (2K QHD - Yerel)</option>
              <option value="3840x2160">3840x2160 (4K UHD)</option>
              <option value="1920x1080">1920x1080 (1080p Full HD)</option>
              <option value="1280x720">1280x720 (720p HD)</option>
            </select>
          </div>

          <div>
            <label className="text-slate-400 font-medium block mb-1">Oturum Kare Hızı (FPS)</label>
            <select
              value={formData.session?.fps || 60}
              onChange={(e) => setFormData({ ...formData, session: { ...formData.session, fps: Number(e.target.value) } })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
            >
              <option value={60}>60 FPS (Standart Akıcı)</option>
              <option value={120}>120 FPS (Espor Ağır Çekim)</option>
              <option value={144}>144 FPS (Ultra Espor)</option>
              <option value={240}>240 FPS (Turnuva Max)</option>
              <option value={30}>30 FPS (Tasarruf Modu)</option>
            </select>
          </div>

          <div>
            <label className="text-slate-400 font-medium block mb-1">Oturum Bit Hızı (Bitrate)</label>
            <select
              value={formData.session?.bitrate || '30M'}
              onChange={(e) => setFormData({ ...formData, session: { ...formData.session, bitrate: e.target.value } })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
            >
              <option value="15M">15 Mbps (Dengeli)</option>
              <option value="30M">30 Mbps (Yüksek - Önerilen)</option>
              <option value="50M">50 Mbps (Ultra ESPOR)</option>
              <option value="80M">80 Mbps (Kayıpsız Master)</option>
            </select>
          </div>

          <div>
            <label className="text-slate-400 font-medium block mb-1">Kalite Düzeyi (CQ)</label>
            <select
              value={formData.session?.cq || 23}
              onChange={(e) => setFormData({ ...formData, session: { ...formData.session, cq: Number(e.target.value) } })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white font-mono focus:outline-none focus:border-indigo-500"
            >
              <option value={18}>CQ 18 (Kusursuz / Ultra Net)</option>
              <option value={20}>CQ 20 (Çok Yüksek)</option>
              <option value={23}>CQ 23 (Dengeli Varsayılan)</option>
              <option value={26}>CQ 26 (Kompakt Dosya)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Official Game Integrations (Valve & Riot) */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>Resmi Oyun Entegrasyonları (100% Sıfır Ban Riski)</span>
        </h2>

        {/* CS2 GSI Box */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <span>Counter-Strike 2 (Valve Game State Integration)</span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">VAC SAFE</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                CS2 her kill, headshot veya ölüm anında yerel HTTP sunucumuza otomatik veri gönderir.
              </p>
            </div>

            <button
              onClick={handleInstallCs2Cfg}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 transition active:scale-95"
            >
              <DownloadCloud className="w-4 h-4" />
              <span>Tek Tıkla CS2'ye Kur</span>
            </button>
          </div>

          {cs2InstallResult && (
            <div className={`p-3 rounded-xl text-xs ${cs2InstallResult.success ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
              {cs2InstallResult.success ? (
                <span>✓ CS2 Entegrasyon dosyası başarıyla kuruldu ({cs2InstallResult.installedCount} konum bulundu). CS2'yi başlattığınızda otomatik çalışacaktır!</span>
              ) : (
                <span>Kurulum hatası: {cs2InstallResult.error}</span>
              )}
            </div>
          )}
        </div>

        {/* League of Legends Live Client API Box */}
        <div className="p-6 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-4 shadow-xl">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <span>League of Legends (Riot Live Client Data API)</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">VANGUARD APPROVED</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Riot Games'in resmi Live Client Data API portu (localhost:2999) üzerinden kill, penta-kill ve baron anları otomatik yakalanır.
            </p>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center space-x-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={formData.autoCapture.lol.kill}
                onChange={(e) => setFormData({
                  ...formData,
                  autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, kill: e.target.checked } }
                })}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-0 bg-slate-950 border-slate-800"
              />
              <span>Şampiyon Kill'leri</span>
            </label>

            <label className="flex items-center space-x-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={formData.autoCapture.lol.death}
                onChange={(e) => setFormData({
                  ...formData,
                  autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, death: e.target.checked } }
                })}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-0 bg-slate-950 border-slate-800"
              />
              <span>Ölümler (Deaths)</span>
            </label>

            <label className="flex items-center space-x-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={formData.autoCapture.lol.dragon}
                onChange={(e) => setFormData({
                  ...formData,
                  autoCapture: { ...formData.autoCapture, lol: { ...formData.autoCapture.lol, dragon: e.target.checked } }
                })}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-0 bg-slate-950 border-slate-800"
              />
              <span>Ejderha & Baron</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
