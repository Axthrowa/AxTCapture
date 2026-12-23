// Rust verisi ile arayüz biçimi arasındaki çeviriler. Tauri'ye bağlı değildir.

/** Rust klibi → arayüz klibi. `url` dosya yolunu oynatılabilir adrese çevirir. */
export function toClip(clip, url) {
  const media = (path) => (path ? url(path) : "");
  return {
    ...clip,
    eventType: clip.eventType || "replay",
    duration: clip.durationSecs || clip.duration || 0,
    fileSize: clip.sizeBytes || 0,
    encoder: clip.encoder || "",
    videoUrl: media(clip.path),
    thumbnailUrl: media(clip.thumbnailPath || clip.thumbnail_path) || (clip.kind === "screenshot" ? media(clip.path) : ""),
    url: media(clip.path),
    createdAt: Date.parse(clip.createdAt || "") || Date.now(),
    metadata: clip.metadata || { weapon: clip.detail, headshot: clip.eventType === "headshot" },
    notes: clip.coachNote || "",
  };
}

// Arayüzden Rust'a adı değişmeden geçen ayarlar.
const PASSTHROUGH = [
  "gameProfiles", "audioMode", "audioApps", "gameVolume", "desktopVolume", "discordVolume", "micVolume",
  "webcamMode", "webcamDevice", "webcamX", "webcamY", "webcamSize", "webcamRadius", "webcamOnlyWhenVisible",
  "showDashboard", "eventFallbackSession",
  "fallbackDir", "ffmpegDir", "minFreeGb", "linkedDirs", "captureWithoutGame", "screenTriggers", "autoHighlight",
  "shareTarget", "s3Endpoint", "s3Region", "s3Bucket", "s3AccessKey", "s3PublicBase", "shareHttpUrl",
  "sharePrivacy", "shareExpiryDays", "autoUpload", "hudDetect", "pubgReplay",
  "matchHighlights", "matchSummary", "overlayHotkey", "linkHotkey", "discordPresenceId", "updateUrl", "compressAfterDays", "autoEdit", "voiceCommand", "voicePhrase",
  "autoCaptureEvents", "autoClipOffGames", "warThunderName", "minecraftName",
  "autoBuffer", "autoSession", "micDevice", "extraGames", "matchFull", "trashDays", "notifyEvents", "setupDone",
];

/** Rust ayarları → ayar sayfalarının biçimi. */
export function uiConfig(settings = {}) {
  const encoder = settings.encoder || (settings.useAv1 ? "av1_nvenc" : "");
  const bitrate = `${settings.bitrateMbps || 30}M`;
  const cq = settings.cq || 23;
  return {
    video: { resolution: settings.resolution || "1920x1080", fps: settings.fps || 60, encoder, cq, bitrate },
    session: { resolution: settings.resolution || "1920x1080", fps: settings.fps || 60, encoder, cq, bitrate },
    buffer: {
      durationSeconds: settings.bufferSeconds || 60,
      preRollSeconds: settings.preRollSeconds || 15,
      postRollSeconds: settings.postRollSeconds || 5,
    },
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
      useRecycleBin: !!settings.useRecycleBin,
      shotHotkey: settings.shotHotkey || "F7",
      clipHotkey: settings.clipHotkey || "F8",
      sessionHotkey: settings.sessionHotkey || "F9",
      markHotkey: settings.markHotkey || "F10",
      // Yayıncı modu bildirimleri ayrıca susturur; burada kullanıcının kendi tercihi gösterilir.
      // (Önceden yayıncı modu açıkken "kapalı" gösterilip öyle kaydediliyordu: bildirimler kalıcı kapanıyordu.)
      notifyClips: settings.notifyOnClip !== false,
      mutedGames: settings.mutedGames || [],
      autoTagFriends: settings.autoTagFriends !== false,
      ...Object.fromEntries(PASSTHROUGH.filter((k) => settings[k] !== undefined).map((k) => [k, settings[k]])),
      clipHotkeys: Array.isArray(settings.clipHotkeys) ? settings.clipHotkeys : [],
      gameSwitchHotkey: settings.gameSwitchHotkey || "",
      qualityPreset: settings.qualityPreset || "custom",
      gpuIndex: settings.gpuIndex ?? -1,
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
      voiceClipping: !!settings.voiceClipping,
      voiceThreshold: settings.voiceThreshold ?? 80,
      bufferStorageMode: settings.bufferStorageMode || "disk",
      hdrTonemap: !!settings.hdrTonemap,
      runAsAdmin: !!settings.runAsAdmin,
      overlayScale: settings.overlayScale ?? 100,
    },
  };
}

/** Ayar sayfalarının biçimi → Rust ayarları. Arayüzün bilmediği ayarlar `settings`ten aynen kalır. */
export function rustSettings(body, settings) {
  const bitrate = parseInt(String(body.session?.bitrate || body.video?.bitrate || "30"), 10);
  const encoder = body.video?.encoder ?? settings.encoder ?? "";
  const options = body.clipOptions || null;
  const next = {
    ...settings,
    resolution: body.video?.resolution || settings.resolution,
    fps: Number(body.video?.fps || settings.fps),
    bitrateMbps: Number.isFinite(bitrate) ? bitrate : settings.bitrateMbps,
    bufferSeconds: Number(body.buffer?.durationSeconds || settings.bufferSeconds),
    preRollSeconds: Number(body.buffer?.preRollSeconds || settings.preRollSeconds),
    postRollSeconds: Number(body.buffer?.postRollSeconds || settings.postRollSeconds),
    encoder,
    useAv1: encoder === "av1_nvenc",
    cq: Number(body.session?.cq || body.video?.cq || settings.cq || 23),
    autoKill: body.autoCapture ? body.autoCapture.lol?.kill !== false : settings.autoKill,
    autoDeath: body.autoCapture ? body.autoCapture.lol?.death !== false : settings.autoDeath,
    autoAssist: settings.autoAssist !== false,
    autoAce: settings.autoAce !== false,
    ...(options ? {
      clipSeconds: Number(options.clipSeconds || settings.clipSeconds || 30),
      captureCursor: options.showCursor !== false,
      forceWindowCapture: !!options.forceWindow,
      watermark: !!options.watermark,
      watermarkPosition: options.watermarkPosition || "bottom-right",
      launchOnStartup: !!options.launchOnStartup,
      clipSound: options.clipSound !== false,
      outputDir: options.outputDir || settings.outputDir,
      cleanupEnabled: options.cleanupEnabled !== false,
      cleanupGb: Number(options.storageGb || settings.cleanupGb || 15),
      cleanupDays: Number(options.storageDays || settings.cleanupDays || 30),
      onlyDeleteSessions: !!options.onlySessions,
      useRecycleBin: !!options.useRecycleBin,
      shotHotkey: options.shotHotkey || "F7",
      clipHotkey: options.clipHotkey || "F8",
      sessionHotkey: options.sessionHotkey || "F9",
      markHotkey: options.markHotkey || "F10",
      notifyOnClip: options.notifyClips !== false,
      mutedGames: Array.isArray(options.mutedGames) ? options.mutedGames : settings.mutedGames || [],
      autoTagFriends: options.autoTagFriends !== false,
      clipHotkeys: Array.isArray(options.clipHotkeys)
        ? options.clipHotkeys
            .filter((h) => h && h.hotkey)
            .map((h) => ({ hotkey: String(h.hotkey), seconds: Math.max(5, Math.min(1200, Number(h.seconds) || 30)) }))
        : settings.clipHotkeys || [],
      gameSwitchHotkey: options.gameSwitchHotkey ?? settings.gameSwitchHotkey ?? "",
      qualityPreset: options.qualityPreset || settings.qualityPreset || "custom",
      gpuIndex: Number(options.gpuIndex ?? settings.gpuIndex ?? -1),
      youtubeAuto: !!options.youtubeAuto,
      autoAssist: options.autoAssist !== false,
      autoAce: options.autoAce !== false,
      autoClutch: options.autoClutch !== false,
      screenshotsEnabled: options.screenshotsEnabled !== false,
      autoGameSwitch: options.autoGameSwitch !== false,
      recordOnStart: !!options.recordOnStart,
      startMinimized: !!options.startMinimized,
      quitOnClose: !!options.quitOnClose,
      focusOnExit: !!options.focusOnExit,
      allowSounds: options.allowSounds !== false,
      soundBookmark: options.soundBookmark !== false,
      soundShot: options.soundShot !== false,
      soundSession: options.soundSession !== false,
      soundAutoclip: options.soundAutoclip !== false,
      remindClip: !!options.remindClip,
      streamerMode: !!options.streamerMode,
      copyOnSave: !!options.copyOnSave,
      aspectMode: options.aspectMode || "fit",
      advancedWindow: !!options.advancedWindow,
      recordingMode: options.recordingMode || "clips",
      disableGameMode: !!options.disableGameMode,
      audioGame: options.audioGame !== false,
      audioDesktop: !!options.audioDesktop,
      audioDiscord: !!options.audioDiscord,
      audioMic: !!options.audioMic,
      audioSeparate: options.audioSeparate !== false,
      noiseSuppression: !!options.noiseSuppression,
      pushToTalk: !!options.pushToTalk,
      pttHotkey: options.pttHotkey || "V",
      monoMic: !!options.monoMic,
      overlayInputs: !!options.overlayInputs,
      overlayKeyboard: options.overlayKeyboard !== false,
      overlayMouse: options.overlayMouse !== false,
      overlayPad: options.overlayPad !== false,
      overlayKeyX: Number(options.overlayKeyX ?? 4),
      overlayKeyY: Number(options.overlayKeyY ?? 70),
      overlayMouseX: Number(options.overlayMouseX ?? 26),
      overlayMouseY: Number(options.overlayMouseY ?? 66),
      overlayPadX: Number(options.overlayPadX ?? 74),
      overlayPadY: Number(options.overlayPadY ?? 64),
      mouseOverlayModel: options.mouseOverlayModel || "x2_superstrike",
      voiceClipping: !!options.voiceClipping,
      voiceThreshold: Number(options.voiceThreshold ?? 80),
      bufferStorageMode: options.bufferStorageMode || "disk",
      hdrTonemap: !!options.hdrTonemap,
      runAsAdmin: !!options.runAsAdmin,
      overlayScale: Number(options.overlayScale ?? 100),
    } : {}),
  };
  if (options) {
    for (const key of PASSTHROUGH) {
      if (options[key] !== undefined) next[key] = options[key];
    }
  }
  return next;
}

/** Üst çubuğun ve kayıt sayfasının durumu. `live` olayla güncellenir, kalanı son okunan durumdan gelir. */
export function statusView({ settings = {}, live = {}, ffmpegProbe = null }) {
  return {
    isActive: (live.mode || "idle") !== "idle",
    mode: live.mode || "idle",
    message: live.message || "",
    activeGame: live.game || null,
    bufferDurationSeconds: live.bufferSeconds || 0,
    bufferTargetSeconds: settings.bufferSeconds || 60,
    sessionSeconds: live.sessionSeconds || 0,
    bookmarks: live.bookmarks || [],
    resolution: settings.resolution,
    fps: settings.fps,
    encoder: settings.encoder || (settings.useAv1 ? "av1_nvenc" : "otomatik"),
    ffmpeg: ffmpegProbe || null,
  };
}

const RESULTS = { win: "Zafer", loss: "Mağlubiyet", draw: "Berabere" };

/** Kayıtlı maç → sayfa satırı. Oran ve rating, round sayısı biliniyorsa hesaplanır. */
export function matchView(match) {
  // Maç demosu bağlıysa kendi satırın resmi verilerle (takas dahil KAST, gerçek hasar) kullanılır.
  const demoMe = match.demo?.me ? (match.demo.players || []).find((p) => p.steamId === match.demo.me) : null;
  const stats = demoMe
    ? { ...(match.stats || {}), rounds: match.demo.rounds, damage: demoMe.damage, kastRounds: demoMe.kastRounds, multiKills: demoMe.multiKills }
    : match.stats || {};
  const rounds = stats.rounds || 0;
  const per = (n) => (rounds ? n / rounds : null);
  const kpr = per(match.kills);
  const dpr = per(match.deaths);
  const apr = per(match.assists);
  const adr = per(stats.damage || 0);
  const kast = rounds ? (100 * (stats.kastRounds || 0)) / rounds : null;
  // HLTV 2.0'ın yaygın kullanılan yaklaşık formülü (takas verisi olmadan).
  const impact = rounds ? 2.13 * kpr + 0.42 * apr - 0.41 : null;
  const rating = rounds ? 0.0073 * kast + 0.3591 * kpr - 0.5329 * dpr + 0.2372 * impact + 0.0032 * adr + 0.1587 : null;
  const live = !match.endedAt;
  return {
    id: match.id,
    game: match.game,
    mapName: match.map,
    date: match.startedAt,
    endedAt: match.endedAt || "",
    live,
    kills: match.kills,
    deaths: match.deaths,
    assists: match.assists,
    headshots: match.headshots,
    hs: match.kills ? Math.round((100 * Math.min(match.headshots, match.kills)) / match.kills) : null,
    highlights: match.highlights,
    aces: match.aces,
    clutches: match.clutches,
    rounds,
    adr: adr == null ? null : adr.toFixed(1),
    kast: kast == null ? null : Math.round(kast),
    kpr: kpr == null ? null : kpr.toFixed(2),
    dpr: dpr == null ? null : dpr.toFixed(2),
    impact: impact == null ? null : impact.toFixed(2),
    rating2: rating == null ? null : rating.toFixed(2),
    mvps: stats.mvps || 0,
    points: stats.score || 0,
    teamScore: stats.teamScore || 0,
    enemyScore: stats.enemyScore || 0,
    multiKills: stats.multiKills || [0, 0, 0, 0, 0],
    result: RESULTS[stats.result] || (live ? "Devam ediyor" : null),
    events: match.events || [],
    demo: match.demo || null,
  };
}
