import React, { useState, useEffect, useRef, useCallback } from 'react';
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
import { desktop } from './lib/desktop';
import { editorApi } from './editor/api';
import { installZoomKeys } from './lib/uiScale';

export default function App() {
  const [activeTab, setActiveTab] = useState('library');
  const [history, setHistory] = useState({ stack: ['library'], index: 0 });
  const [selectedClip, setSelectedClip] = useState(null);
  const [clips, setClips] = useState([]);
  const [shots, setShots] = useState([]);
  const [matches, setMatches] = useState([]);
  const [status, setStatus] = useState(null);
  const [gpu, setGpu] = useState(null);
  const [config, setConfig] = useState(null);
  const [notification, setNotification] = useState(null);
  const [isSessionRecording, setIsSessionRecording] = useState(false);
  const [search, setSearch] = useState('');
  const [viewer, setViewer] = useState(null); // { ids: [], index }
  const [libTab, setLibTab] = useState('all'); // all | me | drafts
  const [meNames, setMeNames] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [editorOpen, setEditorOpen] = useState({ key: 'editor' }); // { clip?, layout?, projectId? }
  const notifyRef = useRef(true);
  notifyRef.current = config?.clipOptions?.notifyClips !== false;

  const fetchData = async () => {
    try {
      const [statusRes, clipsRes, shotsRes, matchesRes, sessionRes] = await Promise.all([
        fetch('/api/status').then(r => r.json()),
        fetch('/api/clips').then(r => r.json()),
        fetch('/api/screenshots').then(r => r.json()),
        fetch('/api/matches').then(r => r.json()),
        fetch('/api/session/status').then(r => r.json())
      ]);
      setStatus(statusRes.status);
      setGpu(statusRes.gpu);
      setConfig(statusRes.config);
      if (Array.isArray(clipsRes)) setClips(clipsRes);
      if (Array.isArray(shotsRes)) setShots(shotsRes);
      if (Array.isArray(matchesRes)) setMatches(matchesRes);
      setIsSessionRecording(sessionRes.isRecording || false);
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
    fetchData();
    const poll = setInterval(async () => {
      try {
        const [statusRes, sessionRes] = await Promise.all([
          fetch('/api/status').then(r => r.json()),
          fetch('/api/session/status').then(r => r.json())
        ]);
        if (statusRes.status) setStatus(statusRes.status);
        setIsSessionRecording(sessionRes.isRecording || false);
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
          fetchData();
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

    return () => {
      clearInterval(poll);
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

  const handleDeleteClip = async (id) => {
    try {
      await fetch(`/api/clips/${id}`, { method: 'DELETE' });
      setClips(prev => prev.filter(c => c.id !== id));
      setShots(prev => prev.filter(c => c.id !== id));
      if (selectedClip?.id === id) setSelectedClip(null);
    } catch (e) {
      console.error('[App] Delete clip error:', e.message);
    }
  };

  const handleSaveConfig = async (newConfig) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newConfig)
      });
      const data = await res.json();
      if (data.error) return showNotification(data.error);
      setConfig(data);
      showNotification('✓ Ayarlar kaydedildi.');
    } catch (e) {
      console.error('[App] Save config error:', e.message);
    }
  };

  // --- Klip görüntüleyici -------------------------------------------------
  const allItems = [...clips, ...shots];
  const openViewer = (list) => (clip) => setViewer({ ids: list.map(c => c.id), index: list.findIndex(c => c.id === clip.id) });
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
    await handleDeleteClip(clip.id);
    setViewer(v => {
      if (!v) return v;
      const ids = v.ids.filter(id => id !== clip.id);
      if (!ids.length) return null;
      return { ids, index: Math.min(v.index, ids.length - 1) };
    });
  };

  const libraryClips = clips.filter(c => c.kind !== 'session');
  const sessionClips = clips.filter(c => c.kind === 'session');
  const lowerMe = meNames.map((n) => n.toLowerCase());
  const myClips = libraryClips.filter((c) => (c.people || []).some((n) => lowerMe.includes(String(n).toLowerCase())));

  // Toplu işlemler
  const bulk = (withMontage) => ({
    remove: async (ids) => {
      for (const id of ids) await handleDeleteClip(id);
      showNotification(`${ids.length} klip silindi`);
    },
    album: async (ids, name) => {
      for (const id of ids) {
        const clip = allItems.find((c) => c.id === id);
        if (!clip || (clip.albums || []).includes(name)) continue;
        try {
          const raw = await desktop.updateClip(id, { albums: [...(clip.albums || []), name] });
          replaceClip({ ...clip, albums: raw.albums || [] });
        } catch (e) {
          showNotification(String(e));
        }
      }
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
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0c0c0d] text-slate-100">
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
        <Rail activeTab={activeTab} onSelectTab={goTab} />

        <main className="flex-1 overflow-y-auto bg-[#111113] relative pb-8 rounded-tl-xl">
          {status?.message && (
            <div className="fixed bottom-0 left-14 right-0 z-40 h-7 px-4 flex items-center gap-2 border-t border-white/5 bg-[#0c0c0d]/95 text-[11px] text-white/45 font-mono truncate">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${status.mode === 'session' ? 'bg-red-400 animate-pulse' : status.isActive ? 'bg-lime-400' : 'bg-white/20'}`} />
              <span className="truncate">{status.message}</span>
            </div>
          )}
          {notification && (
            <div className="fixed bottom-10 right-6 z-[70] flex items-center space-x-2 px-4 py-3 rounded-xl bg-[#1c1c1f] text-white shadow-2xl ring-1 ring-white/10 text-xs font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400" />
              <span>{notification}</span>
            </div>
          )}

          {activeTab === 'library' && (
            <ClipLibrary
              key={libTab}
              clips={libTab === 'me' ? myClips : libraryClips}
              search={search}
              onOpen={openViewer(libTab === 'me' ? myClips : libraryClips)}
              onFavorite={toggleFavorite}
              tabs={[
                { id: 'all', label: 'Klipler', count: libraryClips.length },
                { id: 'me', label: 'Bulunduğum klipler', count: myClips.length },
                { id: 'drafts', label: 'Taslaklar', count: libTab === 'drafts' ? drafts.length : undefined },
              ]}
              activeTab={libTab}
              onTab={setLibTab}
              bulk={bulk(true)}
              empty={libTab === 'me'
                ? `Etiketlendiğin klip yok. Bir klipte “Kişi etiketle” ile kendi adını (${meNames.join(', ') || 'Steam adın'}) ekleyebilirsin.`
                : undefined}
            >
              {libTab === 'drafts' && (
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
              <ClipLibrary
                title="Uzun kayıtlar"
                clips={sessionClips}
                search={search}
                onOpen={openViewer(sessionClips)}
                onFavorite={toggleFavorite}
                bulk={bulk(false)}
                empty="Henüz uzun kayıt yok. Üst çubuktaki “Uzun kayıt” ile başlat."
              />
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
              onSelectClip={(clip) => openViewer(clips)(clip)}
            />
          )}

          {activeTab === 'games' && (
            <GamesView activeGame={status?.activeGame} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              config={config}
              gpu={gpu}
              onSaveConfig={handleSaveConfig}
            />
          )}
        </main>
      </div>

      {viewerClip && (
        <ClipViewer
          clip={viewerClip}
          index={viewer.index}
          total={viewer.ids.length}
          onClose={() => setViewer(null)}
          onNavigate={navigate}
          onDelete={deleteFromViewer}
          onChanged={replaceClip}
          onNotify={showNotification}
          onOpenEditor={(clip, opts = {}) => openEditor({ clip, layout: opts.layout })}
        />
      )}
    </div>
  );
}
