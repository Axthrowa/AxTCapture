import React, { useState, useEffect, useRef } from 'react';
import Navbar from './components/Navbar';
import Sidebar from './components/Sidebar';
import LibraryView from './pages/LibraryView';
import ReviewView from './pages/ReviewView';
import MatchesView from './pages/MatchesView';
import MontageView from './pages/MontageView';
import SettingsView from './pages/SettingsView';
import GamesView from './pages/GamesView';
import ScreenshotsView from './pages/ScreenshotsView';
import FullSessionView from './pages/FullSessionView';
import VideoEditorView from './pages/VideoEditorView';

export default function App() {
  const [activeTab, setActiveTab] = useState('library');
  const [selectedClip, setSelectedClip] = useState(null);
  const [clips, setClips] = useState([]);
  const [matches, setMatches] = useState([]);
  const [status, setStatus] = useState(null);
  const [gpu, setGpu] = useState(null);
  const [config, setConfig] = useState(null);
  const [notification, setNotification] = useState(null);
  const [isSessionRecording, setIsSessionRecording] = useState(false);
  const notifyRef = useRef(true);
  notifyRef.current = config?.clipOptions?.notifyClips !== false;

  // Fetch initial data
  const fetchData = async () => {
    try {
      const [statusRes, clipsRes, matchesRes, sessionRes] = await Promise.all([
        fetch('/api/status').then(r => r.json()),
        fetch('/api/clips').then(r => r.json()),
        fetch('/api/matches').then(r => r.json()),
        fetch('/api/session/status').then(r => r.json())
      ]);
      setStatus(statusRes.status);
      setGpu(statusRes.gpu);
      setConfig(statusRes.config);
      setClips(clipsRes);
      setMatches(matchesRes);
      setIsSessionRecording(sessionRes.isRecording || false);
    } catch (e) {
      console.warn('[App] Fetch data error:', e.message);
    }
  };

  useEffect(() => {
    fetchData();

    // Setup WebSocket connection
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'init') {
          setStatus(data.status);
          setGpu(data.gpu);
          setConfig(data.config);
        } else if (data.type === 'clip:saved') {
          setClips(prev => [data.payload, ...prev]);
          if (notifyRef.current) {
            showNotification(`Yeni klip: ${data.payload.title}`);
          }
        } else if (data.type === 'screenshot:taken') {
          showNotification(`📸 Ekran Görüntüsü Alındı!`);
        } else if (data.type === 'session:started') {
          setIsSessionRecording(true);
          showNotification(`🔴 Tam Oturum Kaydı Başladı!`);
        } else if (data.type === 'session:stopped') {
          setIsSessionRecording(false);
          showNotification(`✓ Oturum Kaydı Kaydedildi!`);
        } else if (data.type === 'clip:deleted') {
          setClips(prev => prev.filter(c => c.id !== data.id));
        } else if (data.type === 'buffer:started' || data.type === 'buffer:stopped') {
          setStatus(prev => ({ ...prev, ...(data.payload || {}) }));
        }
      } catch (err) {
        console.error('[WS] Parse error:', err);
      }
    };

    // Keyboard Hotkeys: F7 (Screenshot), F8 (Clip), F9 (Full Session)
    const handleKeyDown = (e) => {
      if (e.key === 'F8') {
        e.preventDefault();
        handleTriggerClip();
      } else if (e.key === 'F7') {
        e.preventDefault();
        handleTakeScreenshot();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleToggleSession();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      ws.close();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSessionRecording]);

  const showNotification = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  const handleTriggerClip = async () => {
    try {
      const res = await fetch('/api/trigger-clip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration: 30 })
      });
      const data = await res.json();
      if (data.clip) {
        setClips(prev => [data.clip, ...prev]);
        showNotification(`⚡ Klip Kaydedildi! (${data.clip.title})`);
      }
    } catch (e) {
      console.error('[App] Trigger clip error:', e.message);
    }
  };

  const handleTakeScreenshot = async () => {
    try {
      const res = await fetch('/api/screenshots', { method: 'POST' });
      const data = await res.json();
      if (data.screenshot) {
        showNotification(`📸 Ekran Görüntüsü Alındı!`);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleSession = async () => {
    try {
      if (isSessionRecording) {
        const res = await fetch('/api/session/stop', { method: 'POST' });
        const data = await res.json();
        setIsSessionRecording(false);
        showNotification(`✓ Tam Oturum Kaydedildi: ${data.session?.title || ''}`);
      } else {
        const res = await fetch('/api/session/start', { method: 'POST' });
        const data = await res.json();
        setIsSessionRecording(true);
        showNotification(`🔴 Tam Oturum Kaydı Başladı!`);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSimulateEvent = async (game, event) => {
    try {
      const res = await fetch('/api/simulate-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game, event, headshot: true, weapon: 'AK-47' })
      });
      const data = await res.json();
      if (data.clip) {
        setClips(prev => [data.clip, ...prev]);
        showNotification(`🎯 Test ${event.toUpperCase()} Olayı Başarıyla Klipelendi!`);
      }
    } catch (e) {
      console.error('[App] Simulate event error:', e.message);
    }
  };

  const handleDeleteClip = async (id) => {
    try {
      await fetch(`/api/clips/${id}`, { method: 'DELETE' });
      setClips(prev => prev.filter(c => c.id !== id));
      if (selectedClip?.id === id) {
        setSelectedClip(null);
        setActiveTab('library');
      }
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
      setConfig(data);
      showNotification('✓ Ayarlar başarıyla güncellendi.');
    } catch (e) {
      console.error('[App] Save config error:', e.message);
    }
  };

  const handleSelectClipForReview = (clip) => {
    setSelectedClip(clip);
    setActiveTab('review');
  };

  const handleSelectClipForEditor = (clip) => {
    setSelectedClip(clip);
    setActiveTab('editor');
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Telemetry & Controls Navbar */}
      <Navbar
        status={status}
        gpu={gpu}
        activeGame={status?.activeGame}
        onTriggerClip={handleTriggerClip}
        onTakeScreenshot={handleTakeScreenshot}
        onToggleSession={handleToggleSession}
        isSessionRecording={isSessionRecording}
      />

      {/* Main Workspace (Sidebar + Dynamic View) */}
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setActiveTab(tab);
          }}
          clipsCount={clips.length}
        />

        <main className="flex-1 overflow-y-auto bg-gradient-to-b from-[#0b0f19] to-slate-950 relative">
          {/* Notification Toast */}
          {notification && (
            <div className="fixed bottom-6 right-6 z-50 flex items-center space-x-2 px-4 py-3 rounded-2xl bg-indigo-600 text-white shadow-2xl shadow-indigo-500/40 border border-indigo-400 text-xs font-semibold animate-bounce">
              <span>{notification}</span>
            </div>
          )}

          {activeTab === 'library' && (
            <LibraryView
              clips={clips}
              onSelectClip={handleSelectClipForReview}
              onDeleteClip={handleDeleteClip}
              onSimulateEvent={handleSimulateEvent}
            />
          )}

          {activeTab === 'screenshots' && (
            <ScreenshotsView
              onTakeScreenshot={handleTakeScreenshot}
            />
          )}

          {activeTab === 'session' && (
            <FullSessionView
              activeGame={status?.activeGame}
            />
          )}

          {activeTab === 'editor' && (
            <VideoEditorView
              clips={clips}
              onSelectClip={handleSelectClipForReview}
            />
          )}

          {activeTab === 'review' && (
            <ReviewView
              clip={selectedClip || clips[0]}
              onBack={() => setActiveTab('library')}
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
              onSelectClip={handleSelectClipForReview}
            />
          )}

          {activeTab === 'games' && (
            <GamesView
              activeGame={status?.activeGame}
            />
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
    </div>
  );
}
