import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { TopBar, Rail } from './shell/Chrome';
import ClipLibrary, { DraftGrid } from './shell/ClipLibrary';
import ClipViewer from './shell/ClipViewer';
import ReviewView from './pages/ReviewView';
import MatchesView from './pages/MatchesView';
import MontageView from './pages/MontageView';
import SettingsView from './pages/SettingsView';
import GamesView from './pages/GamesView';
import FullSessionView from './pages/FullSessionView';
import Editor from './editor/Editor';
import AlbumsView from './shell/AlbumsView';
import FreeUpSpace from './shell/FreeUpSpace';
import SetupWizard from './shell/SetupWizard';
import TrashGrid from './shell/TrashGrid';
import { relinkFlow } from './pages/settings/MedalExtras';
import { HardDrive } from 'lucide-react';
import { call, desktop } from './lib/desktop';
import { editorApi } from './editor/api';
import { installZoomKeys } from './lib/uiScale';
import { closeWhenHidden, isShown, onShown, pollShown } from './lib/events';
import { Toast } from './components/ui';

// Kullanıcının kendi aldığı ya da ürettiği klipler; bunların dışındakiler oyun olayıyla alınmıştır.
const MANUAL_TYPES = new Set(['manual', 'replay', 'clip', 'session', 'edit', 'trim', 'screenshot', 'import', 'obs', 'montage', '']);

// Tepsideyken kapatılan pencere, açılınca kaldığı sayfadan sürer.
const RESUME_KEY = 'axt.resumeTab';
const resumeTab = localStorage.getItem(RESUME_KEY) || 'library';
localStorage.removeItem(RESUME_KEY);

export default function App() {
  const [activeTab, setActiveTab] = useState(resumeTab);
  const [history, setHistory] = useState({ stack: [resumeTab], index: 0 });
  const tabRef = useRef(activeTab);
  tabRef.current = activeTab;
  useEffect(() => closeWhenHidden(60000, () => localStorage.setItem(RESUME_KEY, tabRef.current)), []);
  const [selectedClip, setSelectedClip] = useState(null);
  const [clips, setClips] = useState([]);
  const [shots, setShots] = useState([]);
  const [matches, setMatches] = useState([]);
  const [status, setStatus] = useState(null);
  const [config, setConfig] = useState(null);
  const [notification, setNotification] = useState(null);
  const [isSessionRecording, setIsSessionRecording] = useState(false);
  const [search, setSearch] = useState('');
  const [viewer, setViewer] = useState(null); // { ids: [], index }
  const [libTab, setLibTab] = useState('all'); // all | me | drafts
  const [meNames, setMeNames] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [freeUp, setFreeUp] = useState(false);
  const [setupClosed, setSetupClosed] = useState(false);
  const [trashCount, setTrashCount] = useState(undefined);
  const trashDays = config?.clipOptions?.trashDays ?? 3;
  const [storage, setStorage] = useState(null);
  // FAZ K9 · Depolama uyarısı: sınıra %90 yaklaşınca ya da disk boşu yedek eşiğinin altına inince
  useEffect(() => {
    const load = () => desktop.storage().then(setStorage).catch(() => {});
    load();
    return pollShown(load, 60000);
  }, []);
  const storageWarn = storage && ((storage.limitBytes && storage.bytes / storage.limitBytes > 0.9) || (storage.freeBytes && storage.minFreeBytes && storage.freeBytes < storage.minFreeBytes * 1.5));
  // Oyun yokken kayıt yeni kurulumda kapalı; açık olan mevcut kullanıcıya bir kez hatırlatılır.
  const desktopCapture = config?.clipOptions?.captureWithoutGame;
  useEffect(() => {
    if (desktopCapture === undefined || localStorage.getItem('axt.desktopCaptureNote')) return;
    localStorage.setItem('axt.desktopCaptureNote', '1');
    if (desktopCapture) showNotification('Oyun yokken masaüstü de kaydediliyor. Kapatmak için: Ayarlar → Kayıt ayarları.');
  }, [desktopCapture]);
  const [editorOpen, setEditorOpen] = useState({ key: 'editor' }); // { clip?, layout?, projectId? }
  const notifyRef = useRef(true);
  notifyRef.current = config?.clipOptions?.notifyClips !== false && !config?.clipOptions?.streamerMode;

  const fetchData = async () => {
    try {
      const [statusRes, clipsRes, shotsRes, matchesRes] = await Promise.all([
        fetch('/api/status').then(r => r.json()),
        fetch('/api/clips').then(r => r.json()),
        fetch('/api/screenshots').then(r => r.json()),
        fetch('/api/matches').then(r => r.json())
      ]);
      setStatus(statusRes.status);
      setConfig(statusRes.config);
      if (Array.isArray(clipsRes)) setClips(clipsRes);
      if (Array.isArray(shotsRes)) setShots(shotsRes);
      if (Array.isArray(matchesRes)) setMatches(matchesRes);
      setIsSessionRecording(statusRes.status?.mode === 'session');
    } catch (e) {
      console.warn('[App] Fetch data error:', e.message);
    }
  };

  useEffect(() => installZoomKeys(), []);

  useEffect(() => {
    desktop.tagCatalog().then((c) => setMeNames(c?.me || [])).catch(() => {});
  }, []);

  const loadDrafts = () => editorApi.projects().then((list) => setDrafts(Array.isArray(list) ? list : [])).catch(() => setDrafts([]));
  useEffect(() => {
    if (activeTab === 'library' && libTab === 'drafts') loadDrafts();
  }, [activeTab, libTab]);

  const openEditor = (opts = {}) => {
    setEditorOpen({ key: `${opts.clip?.id || opts.projectId || 'editor'}-${Date.now()}`, ...opts });
    setSelectedClip(opts.clip || null);
    setViewer(null);
    goTab('editor');
  };

  useEffect(() => {
    let stale = false;
    fetchData();
    const stopPoll = pollShown(async () => {
      try {
        const statusRes = await fetch('/api/status').then(r => r.json());
        if (statusRes.status) setStatus(statusRes.status);
        // FAZ S1 · Bozuk kayıt dosyası: kurtarıldıysa bildir; kurtarılamadıysa üzerine yazmak için onay iste.
        for (const note of statusRes.storage || []) {
          if (note.kind !== 'blocked') { showNotification(note.message); continue; }
          if (window.confirm(`${note.message}

Bozuk dosya kenara alınıp (silinmez) boş kayıtla devam edilsin mi?`)) {
            desktop.storageAllowOverwrite(note.file)
              .then(() => showNotification('Kayıt dosyası sıfırlandı; bozuk kopya saklandı.'))
              .catch((err) => showNotification(String(err)));
          }
        }
        setIsSessionRecording(statusRes.status?.mode === 'session');
      } catch (e) {
        // sessiz: bir sonraki turda tekrar dener
      }
    }, 1500);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'library:changed') {
          // Gizliyken liste yenilenmez; pencere açılınca bir kez yenilenir.
          if (isShown()) fetchData(); else stale = true;
        } else if (data.type === 'notice') {
          if (data.message) showNotification(data.message);
        } else if (data.type === 'clip:saved') {
          const clip = data.payload;
          const put = (prev) => [clip, ...prev.filter(c => c.id !== clip.id)];
          if (clip.kind === 'screenshot') setShots(put);
          else setClips(put);
          if (notifyRef.current && clip.kind !== 'screenshot') {
            showNotification(`Yeni klip: ${clip.title}`);
          }
        }
      } catch (err) {
        console.error('[WS] Parse error:', err);
      }
    };

    // Kısayollar (F7/F8/F9…) Rust tarafında global olarak kayıtlı; burada ayrıca dinlenmez,
    // yoksa uygulama odaktayken aynı tuş iki kez klip alır.

    // Pencere öne gelince klasörden silinen dosyalar hemen kütüphaneden düşsün (değiştiyse liste yenilenir).
    const syncLibrary = () => { if (isShown()) desktop.syncLibrary().catch(() => {}); };
    window.addEventListener('focus', syncLibrary);
    const stopSync = onShown((now) => {
      if (now && stale) { stale = false; fetchData(); }
      syncLibrary();
    });

    return () => {
      stopPoll();
      stopSync();
      window.removeEventListener('focus', syncLibrary);
      ws.close();
    };
  }, []);

  const showNotification = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  const goTab = (tab) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setHistory(({ stack, index }) => {
      const next = [...stack.slice(0, index + 1), tab];
      return { stack: next, index: next.length - 1 };
    });
  };
  const moveHistory = (delta) => {
    setHistory(({ stack, index }) => {
      const next = Math.min(stack.length - 1, Math.max(0, index + delta));
      setActiveTab(stack[next]);
      return { stack, index: next };
    });
  };

  const handleTakeScreenshot = async () => {
    try {
      const res = await fetch('/api/screenshots', { method: 'POST' });
      const data = await res.json();
      if (data.screenshot) {
        setShots(prev => [data.screenshot, ...prev]);
        showNotification('📸 Ekran görüntüsü alındı');
      } else if (data.error) {
        showNotification(data.error);
      }
    } catch (e) {
      showNotification(String(e.message || e));
    }
  };

  const handleToggleSession = async () => {
    try {
      if (isSessionRecording) {
        const res = await fetch('/api/session/stop', { method: 'POST' });
        const data = await res.json();
        if (data.error) return showNotification(data.error);
        setIsSessionRecording(false);
        showNotification('Uzun kayıt bitti, dosya hazırlanıyor…');
      } else {
        const res = await fetch('/api/session/start', { method: 'POST' });
        const data = await res.json();
        if (data.error) return showNotification(data.error);
        setIsSessionRecording(true);
        showNotification('🔴 Uzun kayıt başladı');
      }
    } catch (e) {
      showNotification(String(e.message || e));
    }
  };

  const handleToggleReplay = async () => {
    try {
      const on = status?.isActive;
      const res = await fetch(on ? '/api/buffer/stop' : '/api/buffer/start', { method: 'POST' });
      const data = await res.json();
      if (data.error) return showNotification(data.error);
      showNotification(on ? 'Anlık tekrar kapatıldı' : 'Anlık tekrar açıldı');
      fetchData();
    } catch (e) {
      showNotification(String(e.message || e));
    }
  };

  // Listeyi bir kez günceller; silinemeyen klip listede kalır ve nedeni bildirilir.
  const deleteClips = async (ids, done) => {
    const gone = new Set();
    let error = '';
    for (const id of ids) {
      try {
        await call('delete_clip', { id });
        gone.add(id);
      } catch (e) {
        error = String(e.message || e);
      }
    }
    const keep = (prev) => prev.filter(c => !gone.has(c.id));
    setClips(keep);
    setShots(keep);
    if (gone.has(selectedClip?.id)) setSelectedClip(null);
    if (error) showNotification(`${ids.length - gone.size} kayıt silinemedi: ${error}`);
    else if (done) showNotification(done);
    return !error;
  };

  const handleSaveConfig = async (newConfig, { silent = false } = {}) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newConfig)
      });
      const data = await res.json();
      if (data.error) return showNotification(data.error);
      setConfig(data);
      if (!silent) showNotification('✓ Ayarlar kaydedildi.');
      return true;
    } catch (e) {
      console.error('[App] Save config error:', e.message);
    }
  };

  // --- Klip görüntüleyici -------------------------------------------------
  const allItems = [...clips, ...shots];
  const openViewer = (all) => (clip, list = all) => setViewer({ ids: list.map(c => c.id), index: list.findIndex(c => c.id === clip.id) });
  const viewerClip = viewer ? allItems.find(c => c.id === viewer.ids[viewer.index]) : null;
  const navigate = useCallback((delta) => {
    setViewer(v => (v ? { ...v, index: Math.min(v.ids.length - 1, Math.max(0, v.index + delta)) } : v));
  }, []);
  const replaceClip = (next) => {
    const swap = (prev) => prev.map(c => (c.id === next.id ? { ...c, ...next } : c));
    setClips(swap);
    setShots(swap);
  };
  const toggleFavorite = async (clip) => {
    try {
      const raw = await desktop.favorite(clip.id);
      replaceClip({ ...clip, favorite: raw.favorite });
    } catch (e) {
      showNotification(String(e));
    }
  };
  const deleteFromViewer = async (clip) => {
    if (!(await deleteClips([clip.id]))) return;
    setViewer(v => {
      if (!v) return v;
      const ids = v.ids.filter(id => id !== clip.id);
      if (!ids.length) return null;
      return { ids, index: Math.min(v.index, ids.length - 1) };
    });
  };

  // Durum 1,5 saniyede bir yenilenir; listeler yalnızca klipler değişince yeniden kurulur.
  const libraryClips = useMemo(() => clips.filter(c => c.kind !== 'session'), [clips]);
  const sessionClips = useMemo(() => clips.filter(c => c.kind === 'session'), [clips]);
  // Medal "Auto Clips": olayla (öldürme, gol, galibiyet…) kendiliğinden alınan klipler
  const autoClips = useMemo(() => libraryClips.filter((c) => !MANUAL_TYPES.has(String(c.eventType || '').toLowerCase())), [libraryClips]);
  const myClips = useMemo(() => {
    const lowerMe = meNames.map((n) => n.toLowerCase());
    return libraryClips.filter((c) => (c.people || []).some((n) => lowerMe.includes(String(n).toLowerCase())));
  }, [libraryClips, meNames]);

  // Toplu işlemler
  const bulk = (withMontage) => ({
    remove: async (ids) => {
      await deleteClips(ids, trashDays ? `${ids.length} klip Son Silinenler'e taşındı (${trashDays} gün geri yüklenebilir)` : `${ids.length} klip silindi`);
      setTrashCount(undefined);
    },
    deleteNote: trashDays ? `Klipler ${trashDays} gün Son Silinenler'de bekler, geri yüklenebilir.` : 'Bu işlem geri alınamaz.',
    album: async (ids, name) => {
      try {
        await desktop.albumAdd(name, ids);
      } catch (e) {
        showNotification(String(e));
        return;
      }
      const picked = new Set(ids);
      const put = (prev) => prev.map((c) => (picked.has(c.id) && !(c.albums || []).includes(name) ? { ...c, albums: [...(c.albums || []), name] } : c));
      setClips(put);
      setShots(put);
      showNotification(`“${name}” albümüne eklendi`);
    },
    // Montaj sihirbazı: seçili kliplerle editörde açılır (olay anları + geçiş + müzik)
    montage: withMontage ? async (ids) => openEditor({ montageIds: ids }) : null,
    export: async (ids) => {
      try {
        const folder = await desktop.pickFolder();
        if (!folder) return;
        const count = await desktop.exportClips(ids, folder);
        showNotification(`${count} dosya kopyalandı`);
        desktop.reveal(folder);
      } catch (e) {
        showNotification(String(e));
      }
    },
  });

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0c0c0d] text-gray-100">
      <TopBar
        status={status}
        hotkeys={config?.clipOptions}
        clipSeconds={config?.clipOptions?.clipSeconds}
        canBack={history.index > 0}
        canForward={history.index < history.stack.length - 1}
        onBack={() => moveHistory(-1)}
        onForward={() => moveHistory(1)}
        search={search}
        onSearch={(value) => {
          setSearch(value);
          if (value && !['library', 'screenshots', 'session'].includes(activeTab)) goTab('library');
        }}
        onToggleReplay={handleToggleReplay}
        isSessionRecording={isSessionRecording}
        onToggleSession={handleToggleSession}
      />

      <div className="flex-1 flex overflow-hidden">
        <Rail activeTab={activeTab} onSelectTab={goTab} onStorage={() => setFreeUp(true)} />

        <main className="flex-1 overflow-y-auto bg-gray-950 relative pb-8 rounded-tl-xl">
          {status?.ffmpeg && (!status.ffmpeg.version || !status.ffmpeg.gfxcapture) && (
            <div className="sticky top-0 z-50 m-4 flex items-start gap-3 rounded-xl border border-red-500/40 bg-red-950/80 p-4 text-sm text-red-100 shadow-2xl">
              <div className="min-w-0 flex-1">
                <div className="font-bold">{status.ffmpeg.version ? 'FFmpeg oyun yakalamayı desteklemiyor' : 'FFmpeg bulunamadı'}</div>
                <div className="mt-1 text-xs text-red-200/80">
                  {status.ffmpeg.version
                    ? `Kullanılan FFmpeg (${status.ffmpeg.path}) "gfxcapture" filtresi içermiyor; kayıt ve klip alınamaz. FFmpeg 8 veya üstü gerekir.`
                    : "Kayıt, klip ve düzenleme FFmpeg olmadan çalışmaz. Uygulamayı yeniden kurmak paketli FFmpeg'i geri getirir; kendi FFmpeg'ini kullanıyorsan klasörünü ayarlardan seç."}
                </div>
              </div>
              <button onClick={() => goTab('settings')} className="shrink-0 rounded-lg bg-red-500/30 px-3 py-1.5 text-xs font-bold hover:bg-red-500/50">Ayarlar</button>
            </div>
          )}
          {status?.message && (
            <div className="fixed bottom-0 left-14 right-0 z-40 h-7 px-4 flex items-center gap-2 border-t border-white/5 bg-[#0c0c0d]/95 text-[11px] text-white/45 font-mono truncate">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${status.mode === 'session' ? 'bg-red-400 animate-pulse' : status.isActive ? 'bg-lime-400' : 'bg-white/20'}`} />
              <span className="truncate">{status.message}</span>
            </div>
          )}
          {/* Düzenleyicinin kendi bildirimi var; ikisi üst üste binmesin */}
          {activeTab !== 'editor' && <Toast>{notification}</Toast>}

          {activeTab === 'library' && (
            <ClipLibrary
              key={libTab}
              clips={libTab === 'me' ? myClips : libTab === 'auto' ? autoClips : libraryClips}
              search={search}
              onOpen={openViewer(libTab === 'me' ? myClips : libTab === 'auto' ? autoClips : libraryClips)}
              onFavorite={toggleFavorite}
              tabs={[
                { id: 'all', label: 'Klipler', count: libraryClips.length },
                { id: 'auto', label: 'Otomatik klipler', count: autoClips.length },
                { id: 'me', label: 'Bulunduğum klipler', count: myClips.length },
                { id: 'drafts', label: 'Taslaklar', count: libTab === 'drafts' ? drafts.length : undefined },
                { id: 'trash', label: 'Son Silinenler', count: trashCount || undefined },
              ]}
              activeTab={libTab}
              onTab={setLibTab}
              toolbar={(
                <button onClick={() => setFreeUp(true)} className={`flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] ${storageWarn ? 'bg-red-500/15 text-red-200' : 'bg-white/5 text-white/70 hover:text-white'}`} title="Depolama analizi ve temizlik">
                  <HardDrive className="w-3.5 h-3.5" /> Yer aç
                </button>
              )}
              notice={['drafts', 'trash'].includes(libTab) ? null : storageWarn ? (
                <div className="mx-6 mb-3 flex items-center gap-3 rounded-xl border border-red-400/20 bg-red-400/5 px-4 py-2.5 text-[12px] text-red-100/90">
                  <HardDrive className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{storage.limitBytes && storage.bytes / storage.limitBytes > 0.9 ? 'Depolama sınırına yaklaştın; sınır aşılınca en eski klipler silinir.' : 'Kayıt diskinde yer azalıyor.'} Editör önbelleğini temizleyebilir ya da sınırı değiştirebilirsin.</span>
                  <button onClick={() => setFreeUp(true)} className="shrink-0 h-7 px-3 rounded-lg bg-white/10 hover:bg-white/15 font-bold text-white">Yer aç</button>
                </div>
              ) : libraryClips.some((c) => c.missing) ? (
                <div className="mx-6 mb-3 flex items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-2.5 text-[12px] text-amber-100/90">
                  <span className="flex-1">{libraryClips.filter((c) => c.missing).length} klibin dosyası diskte bulunamadı (silinmiş ya da taşınmış). Kayıtlar kartlarda “Dosya bulunamadı” olarak görünür.</span>
                  <button
                    onClick={async () => {
                      try {
                        const msg = await relinkFlow();
                        if (msg) showNotification(msg);
                        fetchData();
                      } catch (e) {
                        showNotification(String(e));
                      }
                    }}
                    className="shrink-0 h-7 px-3 rounded-lg bg-brand-400 text-black font-bold"
                    title="Taşıdığın klasörü seç; dosyalar parmak izi ve adla eşleştirilir"
                  >
                    Yeniden bul…
                  </button>
                  <button
                    onClick={async () => {
                      const ids = libraryClips.filter((c) => c.missing).map((c) => c.id);
                      await deleteClips(ids, `${ids.length} kayıt kütüphaneden kaldırıldı`);
                    }}
                    className="shrink-0 h-7 px-3 rounded-lg bg-white/10 hover:bg-white/15 font-bold text-white"
                  >
                    Kayıtları kaldır
                  </button>
                </div>
              ) : null}
              bulk={bulk(true)}
              empty={libTab === 'auto'
                ? 'Henüz otomatik klip yok. Ayarlar → Otomatik klip bölümünde desteklenen oyunları ve olayları aç.'
                : libTab === 'me'
                ? `Etiketlendiğin klip yok. Bir klipte “Kişi etiketle” ile kendi adını (${meNames.join(', ') || 'Steam adın'}) ekleyebilirsin.`
                : undefined}
            >
              {libTab === 'trash' ? (
                <TrashGrid days={trashDays} notify={showNotification} onChanged={fetchData} onCount={setTrashCount} />
              ) : libTab === 'drafts' && (
                <DraftGrid
                  drafts={drafts}
                  onOpen={(draft) => openEditor({ projectId: draft.id })}
                  onDelete={async (draft) => {
                    await editorApi.deleteProject(draft.id).catch(() => {});
                    await loadDrafts();
                    showNotification('Taslak silindi (kaynak klip duruyor)');
                  }}
                />
              )}
            </ClipLibrary>
          )}

          {activeTab === 'albums' && (
            <AlbumsView
              clips={libraryClips}
              meNames={meNames}
              onOpen={openViewer}
              onMontage={(ids) => openEditor({ montageIds: ids })}
              notify={showNotification}
              onChanged={fetchData}
            />
          )}

          {activeTab === 'screenshots' && (
            <ClipLibrary
              title="Ekran görüntüleri"
              clips={shots}
              search={search}
              onOpen={openViewer(shots)}
              onFavorite={toggleFavorite}
              bulk={bulk(false)}
              empty="Henüz ekran görüntüsü yok. Ekran görüntüsü kısayoluna bas."
            />
          )}

          {activeTab === 'session' && (
            <>
              {sessionClips.length > 0 && <ClipLibrary
                title="Uzun kayıtlar"
                clips={sessionClips}
                search={search}
                onOpen={openViewer(sessionClips)}
                onFavorite={toggleFavorite}
                bulk={bulk(false)}
                empty="Henüz uzun kayıt yok. Üst çubuktaki “Uzun kayıt” ile başlat."
              />}
              <FullSessionView activeGame={status?.activeGame} />
            </>
          )}

          {activeTab === 'editor' && (
            <Editor
              key={editorOpen.key}
              clips={clips}
              initialClip={editorOpen.clip}
              initialLayout={editorOpen.layout}
              initialProjectId={editorOpen.projectId}
              initialMontage={editorOpen.montageIds}
              onExit={() => {
                setSelectedClip(null);
                setEditorOpen({ key: 'editor' });
                goTab('library');
              }}
              onExported={() => fetchData()}
            />
          )}

          {activeTab === 'review' && (
            <ReviewView
              clip={selectedClip || clips[0]}
              onBack={() => goTab('library')}
            />
          )}

          {activeTab === 'matches' && (
            <MatchesView
              matches={matches}
              clips={libraryClips}
              notify={showNotification}
              onOpenEvent={(e) => setViewer({ ids: [e.clip.id], index: 0, startAt: e.seek || 0 })}
              onSupercutDone={() => fetchData()}
              onDeleteMatch={async (id) => {
                await fetch(`/api/matches/${id}`, { method: 'DELETE' });
                setMatches((prev) => prev.filter((match) => match.id !== id));
              }}
              onClearMatches={async () => {
                await fetch('/api/matches', { method: 'DELETE' });
                setMatches([]);
              }}
            />
          )}

          {activeTab === 'montage' && (
            <MontageView
              clips={clips}
              onSelectClip={(clip) => {
                // Yeni montaj listede henüz yoksa ekle; izleyici onu bulsun.
                setClips((prev) => (prev.some((c) => c.id === clip.id) ? prev : [clip, ...prev]));
                setViewer({ ids: [clip.id], index: 0 });
              }}
            />
          )}

          {activeTab === 'games' && (
            <GamesView activeGame={status?.activeGame} hotkeys={config?.clipOptions} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              config={config}
              onSaveConfig={handleSaveConfig}
              onFreeUp={() => setFreeUp(true)}
            />
          )}
        </main>
      </div>

      {viewerClip && (
        <ClipViewer
          clip={viewerClip}
          index={viewer.index}
          total={viewer.ids.length}
          startAt={viewer.startAt}
          onClose={() => setViewer(null)}
          onNavigate={navigate}
          onDelete={deleteFromViewer}
          onChanged={replaceClip}
          onNotify={showNotification}
          onOpenEditor={(clip, opts = {}) => openEditor({ clip, layout: opts.layout })}
        />
      )}
      {config?.clipOptions?.setupDone === false && !setupClosed && (
        <SetupWizard
          config={config}
          onSaveConfig={handleSaveConfig}
          onClip={fetchData}
          onClose={() => {
            setSetupClosed(true);
            handleSaveConfig({ ...config, clipOptions: { ...config.clipOptions, setupDone: true } }, { silent: true });
          }}
        />
      )}
      {freeUp && (
        <FreeUpSpace
          onClose={() => setFreeUp(false)}
          onLibrary={() => goTab('library')}
          notify={showNotification}
          onChanged={() => {
            fetchData();
            desktop.storage().then(setStorage).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
