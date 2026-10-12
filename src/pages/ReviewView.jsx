import React, { useState, useRef, useEffect } from 'react';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  ChevronLeft, 
  ChevronRight, 
  Maximize2, 
  Volume2, 
  VolumeX, 
  Crosshair, 
  Skull, 
  ShieldCheck, 
  Clock, 
  Save, 
  Share2,
  FileText
} from 'lucide-react';
import TelestratorCanvas from '../components/TelestratorCanvas';
import TimelineScrubber from '../components/TimelineScrubber';

export default function ReviewView({ clip, onBack }) {
  const videoRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(clip?.duration || 18);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [notes, setNotes] = useState(clip?.notes || '');
  const [savedNote, setSavedNote] = useState(false);

  const eventTitle = (type) => {
    if (type === 'death') return 'Ölüm';
    if (type === 'assist') return 'Asist';
    if (type === 'ace') return 'Ace';
    if (type === 'clutch') return 'Clutch';
    if (type === 'kill' || type === 'headshot') return 'Öldürme';
    return 'An';
  };
  const clipEvents = [
    ...((clip?.bookmarks || []).map((mark) => ({
      timeSeconds: mark.seconds,
      type: /ölüm|death/i.test(mark.label) ? 'death' : /asist|assist/i.test(mark.label) ? 'assist' : /ace/i.test(mark.label) ? 'ace' : 'kill',
      title: mark.label
    }))),
    // Gerçek olay işaretleri (kayıt sırasında zaman çizgisine yazılan anlar)
    ...((clip?.markers || []).map((m) => ({
      timeSeconds: m.seconds,
      type: m.kind || 'kill',
      title: m.label || eventTitle(m.kind),
    }))),
  ];

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
    }
  };

  const handleSeek = (newTime) => {
    if (videoRef.current) {
      videoRef.current.currentTime = newTime;
      setCurrentTime(newTime);
    }
  };

  // 1-Frame Stepping (1/60s = 0.0166s)
  const stepFrame = (frames) => {
    if (videoRef.current) {
      videoRef.current.pause();
      setIsPlaying(false);
      videoRef.current.currentTime = Math.max(0, Math.min(duration, videoRef.current.currentTime + (frames * (1 / 60))));
    }
  };

  const handleSaveNotes = () => {
    setSavedNote(true);
    setTimeout(() => setSavedNote(false), 1500);
  };

  if (!clip) {
    return (
      <div className="p-12 text-center space-y-4">
        <p className="text-slate-400">Lütfen incelemek için Kütüphaneden bir klip seçin.</p>
        <button
          onClick={onBack}
          className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-semibold"
        >
          Kütüphaneye Dön
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col p-6 space-y-4 max-w-7xl mx-auto overflow-y-auto">
      {/* Top Breadcrumb & Actions */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center space-x-3">
          <button
            onClick={onBack}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-medium transition"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Kütüphaneye Dön</span>
          </button>
          <div className="h-4 w-px bg-slate-800" />
          <h2 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
            <span>{clip.title}</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {clip.game}
            </span>
          </h2>
        </div>

        <div className="flex items-center space-x-2 text-xs">
          <span className="text-slate-400">Kodlayıcı:</span>
          <span className="font-mono text-cyan-400 font-semibold uppercase">{String(clip.encoder || '—').replace('_', ' ')}</span>
        </div>
      </div>

      {/* Main Review Section (Video + Telestrator + Stats) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Left: Video Player & Telestrator (3 cols) */}
        <div className="lg:col-span-3 space-y-3">
          {/* Video Container */}
          <div className="relative aspect-video bg-black rounded-2xl overflow-hidden border border-slate-800/80 shadow-2xl flex items-center justify-center">
            <video
              ref={videoRef}
              src={clip.videoUrl}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onEnded={() => setIsPlaying(false)}
              className="w-full h-full object-contain"
              playsInline
            />

            {/* Telestrator Tactical Drawing Overlay */}
            <TelestratorCanvas videoRef={videoRef} isPaused={!isPlaying} />
          </div>

          {/* Timeline & Event Scrubber */}
          <div className="bg-slate-900/90 border border-slate-800/80 p-4 rounded-2xl space-y-3">
            <TimelineScrubber
              currentTime={currentTime}
              duration={duration}
              onSeek={handleSeek}
              events={clipEvents}
            />

            {/* Player Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-800/60">
              {/* Play / Pause / Step Controls */}
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => handleSeek(Math.max(0, currentTime - 5))}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 text-xs font-mono"
                  title="5 Saniye Geri"
                >
                  -5s
                </button>
                <button
                  onClick={() => stepFrame(-1)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                  title="1 Kare Geri (Frame Step Back)"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <button
                  onClick={togglePlay}
                  className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition-transform active:scale-95"
                >
                  {isPlaying ? <Pause className="w-5 h-5 fill-white" /> : <Play className="w-5 h-5 ml-0.5 fill-white" />}
                </button>

                <button
                  onClick={() => stepFrame(1)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                  title="1 Kare İleri (Frame Step Forward)"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleSeek(Math.min(duration, currentTime + 5))}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 text-xs font-mono"
                  title="5 Saniye İleri"
                >
                  +5s
                </button>
              </div>

              {/* Speed Controls (Slo-Mo) */}
              <div className="flex items-center space-x-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-mono">
                {[0.25, 0.5, 1, 1.5, 2].map((rate) => (
                  <button
                    key={rate}
                    onClick={() => setPlaybackRate(rate)}
                    className={`px-2 py-1 rounded-lg transition ${
                      playbackRate === rate 
                        ? 'bg-indigo-600 text-white font-bold' 
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>

              {/* Volume & Fullscreen */}
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => {
                    if (videoRef.current) {
                      videoRef.current.muted = !isMuted;
                      setIsMuted(!isMuted);
                    }
                  }}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Tactical Esports Stats & Coach Notes (1 col) */}
        <div className="space-y-4">
          {/* Tactical Breakdown Card */}
          <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Crosshair className="w-4 h-4 text-indigo-400" />
              <span>Espor Taktik Değerlendirme</span>
            </h3>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center py-1.5 border-b border-slate-800">
                <span className="text-slate-400">Olay Türü:</span>
                <span className="font-semibold text-emerald-400 uppercase font-mono">{clip.eventType}</span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-slate-800">
                <span className="text-slate-400">Silah / Şampiyon:</span>
                <span className="font-semibold text-white font-mono truncate max-w-[60%] text-right" title={clip.metadata?.weapon || ''}>{clip.metadata?.weapon || '—'}</span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-slate-800">
                <span className="text-slate-400">Headshot:</span>
                <span className={`font-semibold font-mono ${clip.metadata?.headshot ? 'text-cyan-400' : 'text-slate-500'}`}>
                  {clip.metadata?.headshot ? 'EVET (%100)' : 'HAYIR'}
                </span>
              </div>

              {/* Klipteki olay işaretleri (gerçek veriler) */}
              {clipEvents.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                  <div className="text-slate-400 font-medium">Klipteki anlar</div>
                  {clipEvents.slice(0, 6).map((ev, i) => (
                    <button key={i} onClick={() => handleSeek(ev.timeSeconds ?? 0)} className="w-full flex items-center justify-between text-[11px] text-slate-300 hover:text-white">
                      <span className="truncate">{ev.title || ev.type}</span>
                      <span className="font-mono text-slate-500">{`${Math.floor((ev.timeSeconds ?? 0) / 60)}:${String(Math.floor((ev.timeSeconds ?? 0) % 60)).padStart(2, '0')}`}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Coach / Player Notes */}
          <div className="bg-slate-900/90 border border-slate-800/80 rounded-2xl p-5 space-y-3 shadow-xl">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <FileText className="w-4 h-4 text-cyan-400" />
              <span>Taktik Koçluk Notları</span>
            </h3>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Örn: Bu round A-Site girişinde crosshair biraz aşağıda kaldı, pre-aim açısını düzelt..."
              rows={4}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-indigo-500 transition resize-none"
            />
            <button
              onClick={handleSaveNotes}
              className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center space-x-1.5 transition"
            >
              <Save className="w-3.5 h-3.5 text-indigo-400" />
              <span>{savedNote ? 'Kaydedildi ✓' : 'Notu Kaydet'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
