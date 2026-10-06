import { useEffect, useState } from "react";
import Navbar from "../client/src/components/Navbar";
import Sidebar from "../client/src/components/Sidebar";
import LibraryView from "../client/src/pages/LibraryView";
import ReviewView from "../client/src/pages/ReviewView";
import MatchesView from "../client/src/pages/MatchesView";
import MontageView from "../client/src/pages/MontageView";
import SettingsView from "../client/src/pages/SettingsView";
import GamesView from "../client/src/pages/GamesView";
import ScreenshotsView from "../client/src/pages/ScreenshotsView";
import FullSessionView from "../client/src/pages/FullSessionView";
import VideoEditorView from "../client/src/pages/VideoEditorView";
import { api, isDesktop, listWindows, mediaUrl, onEvent, snapshot } from "./api";

function present(clip) {
  if (!clip) return null;
  const url = mediaUrl(clip.path);
  return {
    ...clip,
    videoUrl: url,
    thumbnailUrl: clip.kind === "screenshot" ? url : "",
    url,
    duration: clip.durationSecs || clip.duration || 0,
    fileSize: 0,
    notes: clip.coachNote || "",
  };
}

function toConfig(settings = {}) {
  const encoder = settings.useAv1 ? "av1_nvenc" : "h264_nvenc";
  const bitrate = `${settings.bitrateMbps || 30}M`;
  return {
    video: {
      resolution: settings.resolution || "1920x1080",
      fps: settings.fps || 60,
      encoder,
      cq: settings.cq || 23,
    },
    session: {
      resolution: settings.resolution || "1920x1080",
      fps: settings.fps || 60,
      bitrate,
      encoder,
      cq: settings.cq || 23,
    },
    buffer: {
      durationSeconds: settings.bufferSeconds || 60,
      preRollSeconds: settings.preRollSeconds || 15,
      postRollSeconds: settings.postRollSeconds || 5,
    },
    capture: { monitorId: "primary" },
    autoCapture: {
      cs2: {
        enabled: true,
        kill: settings.autoKill !== false,
        death: settings.autoDeath !== false,
        assist: settings.autoAssist !== false,
        ace: settings.autoAce !== false,
      },
      lol: {
        enabled: true,
        kill: settings.autoKill !== false,
        death: settings.autoDeath !== false,
        dragon: true,
        baron: true,
        ace: settings.autoAce !== false,
      },
    },
    clipOptions: {
      ...settings,
      clipSeconds: settings.clipSeconds || 30,
      showCursor: settings.captureCursor !== false,
      forceWindow: !!settings.forceWindowCapture,
      watermark: !!settings.watermark,
      watermarkPosition: settings.watermarkPosition || "bottom-right",
      launchOnStartup: !!settings.launchOnStartup,
      clipSound: settings.clipSound !== false,
      outputDir: settings.outputDir || "",
      storageGb: settings.cleanupGb || 15,
      storageDays: settings.cleanupDays || 30,
      cleanupEnabled: settings.cleanupEnabled !== false,
      onlySessions: !!settings.onlyDeleteSessions,
      shotHotkey: settings.shotHotkey || "F7",
      clipHotkey: settings.clipHotkey || "F8",
      sessionHotkey: settings.sessionHotkey || "F9",
      markHotkey: settings.markHotkey || "F10",
      notifyClips: settings.notifyOnClip !== false && !settings.streamerMode,
      mutedGames: settings.mutedGames || [],
      discordWebhook: settings.discordWebhook || "",
      youtubeAuto: !!settings.youtubeAuto,
      autoAssist: settings.autoAssist !== false,
      autoAce: settings.autoAce !== false,
      autoClutch: settings.autoClutch !== false,
      screenshotsEnabled: settings.screenshotsEnabled !== false,
      autoGameSwitch: settings.autoGameSwitch !== false,
      recordOnStart: !!settings.recordOnStart,
      startMinimized: !!settings.startMinimized,
      quitOnClose: !!settings.quitOnClose,
      focusOnExit: !!settings.focusOnExit,
      allowSounds: settings.allowSounds !== false,
      soundBookmark: settings.soundBookmark !== false,
      soundShot: settings.soundShot !== false,
      soundSession: settings.soundSession !== false,
      soundAutoclip: settings.soundAutoclip !== false,
      remindClip: !!settings.remindClip,
      streamerMode: !!settings.streamerMode,
      copyOnSave: !!settings.copyOnSave,
      aspectMode: settings.aspectMode || "fit",
      advancedWindow: !!settings.advancedWindow,
      recordingMode: settings.recordingMode || "clips",
      disableGameMode: !!settings.disableGameMode,
      audioGame: settings.audioGame !== false,
      audioDesktop: !!settings.audioDesktop,
      audioDiscord: !!settings.audioDiscord,
      audioMic: !!settings.audioMic,
      audioSeparate: settings.audioSeparate !== false,
      noiseSuppression: !!settings.noiseSuppression,
      pushToTalk: !!settings.pushToTalk,
      pttHotkey: settings.pttHotkey || "V",
      monoMic: !!settings.monoMic,
      overlayInputs: !!settings.overlayInputs,
      overlayKeyboard: settings.overlayKeyboard !== false,
      overlayMouse: settings.overlayMouse !== false,
      overlayPad: settings.overlayPad !== false,
      overlayKeyX: settings.overlayKeyX ?? 4,
      overlayKeyY: settings.overlayKeyY ?? 70,
      overlayMouseX: settings.overlayMouseX ?? 26,
      overlayMouseY: settings.overlayMouseY ?? 66,
      overlayPadX: settings.overlayPadX ?? 74,
      overlayPadY: settings.overlayPadY ?? 64,
      mouseOverlayModel: settings.mouseOverlayModel || "x2_superstrike",
    },
    extra: settings,
  };
}

function fromConfig(form, previous = {}) {
  const bitrate = parseInt(String(form.session?.bitrate || form.video?.bitrate || "30"), 10);
  const opt = form.clipOptions || {};
  return {
    ...previous,
    resolution: form.video?.resolution || previous.resolution,
    fps: Number(form.video?.fps || previous.fps || 60),
    bitrateMbps: Number.isFinite(bitrate) ? bitrate : previous.bitrateMbps,
    bufferSeconds: Number(form.buffer?.durationSeconds || previous.bufferSeconds || 60),
    preRollSeconds: Number(form.buffer?.preRollSeconds || previous.preRollSeconds || 15),
    postRollSeconds: Number(form.buffer?.postRollSeconds || previous.postRollSeconds || 5),
    useAv1: form.video?.encoder === "av1_nvenc",
    cq: Number(form.session?.cq || form.video?.cq || previous.cq || 23),
    autoKill: form.autoCapture?.cs2?.kill !== false,
    autoDeath: form.autoCapture?.cs2?.death !== false,
    autoAssist: form.autoCapture?.cs2?.assist !== false,
    autoAce: form.autoCapture?.cs2?.ace !== false,
    autoClutch: previous.autoClutch !== false,
    clipSeconds: opt.clipSeconds || previous.clipSeconds || 30,
    captureCursor: opt.showCursor !== false,
    outputDir: opt.outputDir || previous.outputDir,
    clipSound: opt.clipSound !== false,
    overlayInputs: !!opt.overlayInputs,
    overlayKeyboard: opt.overlayKeyboard !== false,
    overlayMouse: opt.overlayMouse !== false,
    overlayPad: opt.overlayPad !== false,
    overlayKeyX: Number(opt.overlayKeyX ?? 4),
    overlayKeyY: Number(opt.overlayKeyY ?? 70),
    overlayMouseX: Number(opt.overlayMouseX ?? 26),
    overlayMouseY: Number(opt.overlayMouseY ?? 66),
    overlayPadX: Number(opt.overlayPadX ?? 74),
    overlayPadY: Number(opt.overlayPadY ?? 64),
    mouseOverlayModel: opt.mouseOverlayModel || "x2_superstrike",
    forceWindowCapture: !!opt.forceWindow,
    watermark: !!opt.watermark,
    watermarkPosition: opt.watermarkPosition || "bottom-right",
    launchOnStartup: !!opt.launchOnStartup,
    cleanupEnabled: opt.cleanupEnabled !== false,
    cleanupGb: Number(opt.storageGb || 15),
    cleanupDays: Number(opt.storageDays || 30),
    onlyDeleteSessions: !!opt.onlySessions,
    shotHotkey: opt.shotHotkey || "F7",
    clipHotkey: opt.clipHotkey || "F8",
    sessionHotkey: opt.sessionHotkey || "F9",
    markHotkey: opt.markHotkey || "F10",
    notifyOnClip: opt.notifyClips !== false,
    mutedGames: Array.isArray(opt.mutedGames) ? opt.mutedGames : previous.mutedGames || [],
    discordWebhook: opt.discordWebhook ?? previous.discordWebhook ?? "",
    youtubeAuto: !!opt.youtubeAuto,
    screenshotsEnabled: opt.screenshotsEnabled !== false,
    autoGameSwitch: opt.autoGameSwitch !== false,
    recordOnStart: !!opt.recordOnStart,
    startMinimized: !!opt.startMinimized,
    quitOnClose: !!opt.quitOnClose,
    focusOnExit: !!opt.focusOnExit,
    allowSounds: opt.allowSounds !== false,
    soundBookmark: opt.soundBookmark !== false,
    soundShot: opt.soundShot !== false,
    soundSession: opt.soundSession !== false,
    soundAutoclip: opt.soundAutoclip !== false,
    remindClip: !!opt.remindClip,
    streamerMode: !!opt.streamerMode,
    copyOnSave: !!opt.copyOnSave,
    aspectMode: opt.aspectMode || "fit",
    advancedWindow: !!opt.advancedWindow,
    recordingMode: opt.recordingMode || "clips",
    disableGameMode: !!opt.disableGameMode,
    audioGame: opt.audioGame !== false,
    audioDesktop: !!opt.audioDesktop,
    audioDiscord: !!opt.audioDiscord,
    audioMic: !!opt.audioMic,
    audioSeparate: opt.audioSeparate !== false,
    noiseSuppression: !!opt.noiseSuppression,
    pushToTalk: !!opt.pushToTalk,
    pttHotkey: opt.pttHotkey || "V",
    monoMic: !!opt.monoMic,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState("library");
  const [selectedClip, setSelectedClip] = useState(null);
  const [state, setState] = useState(null);
  const [windows, setWindows] = useState([]);
  const [notification, setNotification] = useState("");

  const refresh = async () => {
    const next = await snapshot();
    setState(next);
    return next;
  };

  const showNotification = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(""), 3500);
  };

  useEffect(() => {
    refresh();
    listWindows().then(setWindows).catch(() => {});
    const poll = setInterval(refresh, 1500);
    const offNotice = onEvent("notice", (event) => showNotification(String(event.payload || "")));
    const offClip = onEvent("clip-saved", () => refresh());
    return () => {
      clearInterval(poll);
      offNotice();
      offClip();
    };
  }, []);

  const clips = (state?.clips || []).map(present);
  const shots = clips.filter((clip) => clip.kind === "screenshot");
  const sessions = clips.filter((clip) => clip.kind === "session");
  const settings = state?.settings || {};
  const live = state?.live || {};
  const recording = live.mode === "session";

  const run = async (fn, ok) => {
    if (!isDesktop()) {
      showNotification("Masaüstü uygulamasında çalışır.");
      return;
    }
    try {
      await fn();
      await refresh();
      if (ok) showNotification(ok);
    } catch (error) {
      showNotification(String(error));
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      <Navbar
        status={{ activeGame: live.game }}
        gpu={{ gpuName: "Donanım", optimalEncoder: settings.useAv1 ? "av1_nvenc" : "h264_nvenc" }}
        activeGame={live.game}
        isSessionRecording={recording}
        hotkeys={settings}
        onTriggerClip={() => run(() => api.saveClip(settings.clipSeconds || 30), "Klip kaydedildi")}
        onTakeScreenshot={() => run(() => api.screenshot(), "Ekran görüntüsü alındı")}
        onToggleSession={() => run(() => (recording ? api.stop() : api.startSession()), recording ? "Oturum durdu" : "Oturum başladı")}
      />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar activeTab={activeTab} onSelectTab={setActiveTab} clipsCount={clips.length} />
        <main className="flex-1 overflow-y-auto bg-gradient-to-b from-[#0b0f19] to-slate-950 relative">
          {notification && (
            <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl bg-indigo-600 text-white shadow-2xl border border-indigo-400 text-xs font-semibold">
              {notification}
            </div>
          )}
          {activeTab === "library" && (
            <LibraryView
              clips={clips.filter((clip) => clip.kind !== "screenshot")}
              onSelectClip={(clip) => {
                setSelectedClip(clip);
                setActiveTab("review");
              }}
              onDeleteClip={(id) => run(() => api.remove(id))}
              onSimulateEvent={(game, event) => run(() => api.mark(event === "death" ? "death" : "kill"), "An işaretlendi")}
            />
          )}
          {activeTab === "screenshots" && (
            <ScreenshotsView shots={shots} onTakeScreenshot={() => run(() => api.screenshot(), "Ekran görüntüsü alındı")} />
          )}
          {activeTab === "session" && (
            <FullSessionView
              activeGame={live.game}
              isRecording={recording}
              sessions={sessions}
              onStart={() => run(() => api.startSession(), "Oturum başladı")}
              onStop={() => run(() => api.stop(), "Oturum durdu")}
              onBookmark={() => run(() => api.bookmark("Önemli an"), "Yer imi bırakıldı")}
            />
          )}
          {activeTab === "editor" && (
            <VideoEditorView
              clips={clips.filter((clip) => clip.kind !== "screenshot")}
              onExport={async (job) => {
                const clip = await api.exportEdit({
                  id: job.clipId,
                  start: job.startTime,
                  end: job.endTime,
                  speed: job.speed || 1,
                  zoom: job.zoom || 1,
                  vertical: false,
                  captions: job.textOverlay ? [{ start: job.startTime, end: job.endTime, text: job.textOverlay }] : [],
                });
                await refresh();
                return present(clip);
              }}
            />
          )}
          {activeTab === "review" && (
            <ReviewView clip={selectedClip || clips.find((clip) => clip.kind !== "screenshot")} onBack={() => setActiveTab("library")} />
          )}
          {activeTab === "matches" && <MatchesView matches={state?.matches || []} />}
          {activeTab === "montage" && (
            <MontageView
              clips={clips}
              onGenerate={async (ids) => {
                await api.montage(ids);
                await refresh();
                showNotification("Montaj hazır");
              }}
            />
          )}
          {activeTab === "games" && <GamesView activeGame={live.game} windows={windows} />}
          {activeTab === "settings" && (
            <SettingsView
              config={toConfig(settings)}
              gpu={{ gpuName: "Oyun penceresi kaydı", optimalEncoder: settings.useAv1 ? "av1_nvenc" : "h264_nvenc" }}
              onInstallGsi={() => api.installHooks()}
              onSaveConfig={(form) => run(() => api.saveSettings(fromConfig(form, settings)), "Ayarlar kaydedildi")}
            />
          )}
        </main>
      </div>
    </div>
  );
}
