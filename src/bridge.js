import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const tauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function media(path) {
  if (!path || !tauri()) return "";
  return convertFileSrc(path);
}

function mapClip(clip) {
  return {
    ...clip,
    eventType: clip.eventType || "replay",
    duration: clip.durationSecs || clip.duration || 0,
    fileSize: clip.fileSize || 0,
    encoder: clip.encoder || "",
    resolution: clip.resolution || "1920x1080",
    fps: clip.fps || 60,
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
  "autoBuffer", "autoSession", "micDevice", "extraGames", "matchFull", "trashDays", "notifyEvents",
];

function electronConfig(settings = {}) {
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
      discordWebhook: settings.discordWebhook || "",
      autoTagFriends: settings.autoTagFriends !== false,
      steamApiKey: settings.steamApiKey || "",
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

const GAMES = [
  { process: "cs2.exe", name: "Counter-Strike 2", category: "FPS" },
  { process: "VALORANT-Win64-Shipping.exe", name: "VALORANT", category: "FPS" },
  { process: "Overwatch.exe", name: "Overwatch 2", category: "FPS" },
  { process: "Deadlock.exe", name: "Deadlock", category: "FPS" },
  { process: "r5apex.exe", name: "Apex Legends", category: "Battle Royale" },
  { process: "FortniteClient-Win64-Shipping.exe", name: "Fortnite", category: "Battle Royale" },
  { process: "TslGame.exe", name: "PUBG: BATTLEGROUNDS", category: "Battle Royale" },
  { process: "TslGame_UC.exe", name: "PUBG: BATTLEGROUNDS", category: "Battle Royale" },
  { process: "TslGame_ZK.exe", name: "PUBG: BATTLEGROUNDS", category: "Battle Royale" },
  { process: "TslGame_BE.exe", name: "PUBG: BATTLEGROUNDS", category: "Battle Royale" },
  { process: "PUBG.exe", name: "PUBG: BATTLEGROUNDS", category: "Battle Royale" },
  { process: "cod.exe", name: "Call of Duty", category: "FPS" },
  { process: "RainbowSix.exe", name: "Rainbow Six Siege", category: "FPS" },
  { process: "bf6.exe", name: "Battlefield 6", category: "FPS" },
  { process: "Battlefield2042.exe", name: "Battlefield 2042", category: "FPS" },
  { process: "League of Legends.exe", name: "League of Legends", category: "MOBA" },
  { process: "dota2.exe", name: "Dota 2", category: "MOBA" },
  { process: "RocketLeague.exe", name: "Rocket League", category: "Sports" },
  { process: "RustClient.exe", name: "Rust", category: "Sandbox" },
  { process: "RobloxPlayerBeta.exe", name: "Roblox", category: "Sandbox" },
  { process: "minecraft.exe", name: "Minecraft", category: "Sandbox" },
  { process: "Cyberpunk2077.exe", name: "Cyberpunk 2077", category: "RPG" },
  { process: "eldenring.exe", name: "Elden Ring", category: "RPG" },
];

async function snap() {
  return invoke("snapshot");
}

const RESULTS = { win: "Zafer", loss: "Mağlubiyet", draw: "Berabere" };

// Kayıtlı maç → sayfa satırı. Oran ve rating, round sayısı biliniyorsa hesaplanır.
function matchView(match) {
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

// Yalnızca ayar + canlı durum isteyen yollar: tüm kütüphaneyi taşımayan hafif komutla yanıtlanır
// (arayüz bunları 1,5 saniyede bir yoklar).
const LIGHT = new Set(["/api/status", "/api/config", "/api/session/status"]);

async function handle(url, init) {
  const path = url.split("?")[0];
  const method = (init?.method || "GET").toUpperCase();
  const body = init?.body ? JSON.parse(init.body) : {};
  const state = await (LIGHT.has(path) || (path === "/api/settings" && method === "GET") ? invoke("status") : snap());
  const settings = state.settings || {};
  const missing = new Set(state.missing || []);
  const clips = (state.clips || []).map((c) => ({ ...mapClip(c), missing: missing.has(c.id) }));
  const shots = clips.filter((clip) => clip.kind === "screenshot");
  const sessions = clips.filter((clip) => clip.kind === "session");
  const live = state.live || {};

  if (path === "/api/status" || path === "/api/config") {
    return json({
      status: {
        isActive: live.mode !== "idle",
        mode: live.mode || "idle",
        message: live.message || "",
        activeGame: live.game || null,
        bufferDurationSeconds: live.bufferSeconds || 0,
        bufferTargetSeconds: settings.bufferSeconds || 60,
        sessionSeconds: live.sessionSeconds || 0,
        resolution: settings.resolution,
        fps: settings.fps,
        encoder: settings.encoder || (settings.useAv1 ? "av1_nvenc" : "otomatik"),
        ffmpeg: state.ffmpegProbe || null,
      },
      gpu: { gpuName: "GPU yakalama", optimalEncoder: settings.encoder || (settings.useAv1 ? "av1_nvenc" : "otomatik"), nvencGen: "Donanım" },
      config: electronConfig(settings),
      storage: state.storage || [],
    });
  }
  if (path === "/api/clips" && method === "GET") return json(clips.filter((c) => c.kind !== "screenshot"));
  if (path.startsWith("/api/clips/") && method === "DELETE") {
    await invoke("delete_clip", { id: path.split("/").pop() });
    return json({ success: true });
  }
  if (path === "/api/matches" && method === "DELETE") {
    await invoke("clear_matches");
    return json({ success: true });
  }
  if (path.startsWith("/api/matches/") && method === "DELETE") {
    await invoke("delete_match", { id: path.split("/").pop() });
    return json({ success: true });
  }
  if (path === "/api/matches") {
    return json((state.matches || []).map(matchView));
  }
  if (path === "/api/analytics") return json({});
  if (path === "/api/settings" && method === "GET") return json(electronConfig(settings));
  if (path === "/api/settings" && method === "POST") {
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
        discordWebhook: options.discordWebhook ?? settings.discordWebhook ?? "",
        autoTagFriends: options.autoTagFriends !== false,
        steamApiKey: options.steamApiKey ?? settings.steamApiKey ?? "",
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
    await invoke("save_settings", { settings: next });
    return json(electronConfig(next));
  }
  if (path === "/api/folder/pick" && method === "POST") {
    const folder = await invoke("pick_folder").catch(() => null);
    return json({ success: true, folder });
  }
  if (path === "/api/folder/open" && method === "POST") {
    await invoke("open_folder", { path: body.path || "" }).catch(() => null);
    return json({ success: true });
  }
  if (path === "/api/overlay/live" && method === "POST") {
    const active = !!body.active;
    const res = await invoke("toggle_live_overlay", { active }).catch(() => false);
    return json({ success: true, active: res });
  }
  if (path === "/api/trigger-clip") {
    const clip = mapClip(await invoke("save_instant_clip", { seconds: body.duration || settings.clipSeconds || 30 }));
    return json({ success: true, clip });
  }
  if (path === "/api/simulate-event") {
    const kind = body.event === "death" ? "death" : "kill";
    const clip = await invoke("mark_moment", { kind });
    return json({ success: true, clip: clip ? mapClip(clip) : null });
  }
  if (path === "/api/screenshots" && method === "GET") return json(shots);
  if (path === "/api/screenshots" && method === "POST") {
    const shot = mapClip(await invoke("take_screenshot"));
    return json({ success: true, screenshot: shot });
  }
  if (path.startsWith("/api/screenshots/") && method === "DELETE") {
    await invoke("delete_clip", { id: path.split("/").pop() });
    return json({ success: true });
  }
  if (path === "/api/session/status") {
    return json({
      isRecording: live.mode === "session",
      activeGame: live.game,
      durationSeconds: live.sessionSeconds || 0,
      bookmarks: live.bookmarks || [],
      bookmarksCount: (live.bookmarks || []).length,
    });
  }
  if (path === "/api/sessions") return json(sessions);
  if (path === "/api/session/start") {
    await invoke("start_session");
    return json({ success: true, status: { isRecording: true } });
  }
  if (path === "/api/session/stop") {
    await invoke("stop_session");
    return json({ success: true, session: sessions[0] || null });
  }
  if (path === "/api/session/bookmark") {
    await invoke("add_bookmark", { label: body.label || "Önemli An" });
    return json({ success: true });
  }
  if (path.startsWith("/api/session/") && method === "DELETE") {
    await invoke("delete_clip", { id: path.split("/").pop() });
    return json({ success: true });
  }
  if (path === "/api/editor/export") {
    const clip = mapClip(await invoke("export_edit", {
      id: body.clipId,
      start: Number(body.startTime || 0),
      end: Number(body.endTime || 10),
      speed: Number(body.speed || 1),
      zoom: Number(body.zoom || 1),
      vertical: false,
      captions: body.textOverlay ? [{ start: Number(body.startTime || 0), end: Number(body.endTime || 10), text: body.textOverlay }] : [],
    }));
    return json({ success: true, clip });
  }
  if (path === "/api/montage") {
    const clip = mapClip(await invoke("make_montage", { ids: body.clipIds || [], title: body.title || null }));
    return json({ success: true, montage: clip, clip });
  }
  if (path === "/api/cs2/install-cfg") {
    const paths = await invoke("install_game_hooks");
    return json({ success: true, installedCount: paths.length, paths });
  }
  if (path === "/api/games/supported") {
    const extra = (settings.extraGames || []).map((game) => ({ ...game, category: "Custom" }));
    const games = [...GAMES, ...extra];
    return json({ games, activeGame: live.game || null, totalCount: games.length });
  }
  if (path === "/api/games/running-processes") {
    const windows = await invoke("list_windows");
    return json({
      success: true,
      candidates: windows.map((item) => ({ process: item.process, name: item.title, category: "Pencere" })),
    });
  }
  if (path === "/api/games/custom" && method === "POST") {
    const processName = String(body.process || "").trim();
    const name = String(body.name || processName).trim();
    const extra = [...(settings.extraGames || [])];
    if (processName && !extra.some((game) => game.process.toLowerCase() === processName.toLowerCase())) {
      extra.push({ process: processName, name });
    }
    await invoke("save_settings", { settings: { ...settings, extraGames: extra } });
    return json({ success: true, customGames: extra });
  }
  if (path === "/api/monitors") {
    const monitors = await invoke("list_monitors");
    const selected = monitors.find((item) => item.index === (settings.monitorIndex || 0)) || monitors.find((item) => item.isPrimary) || monitors[0];
    return json({ monitors, selected, selectedId: selected?.id || "primary" });
  }
  if (path === "/api/monitors/select") {
    const monitors = await invoke("list_monitors");
    const picked = monitors.find((item) => item.id === body.monitorId) || monitors.find((item) => item.isPrimary) || monitors[0];
    await invoke("save_settings", { settings: { ...settings, monitorIndex: picked?.index || 0 } });
    return json({ success: true, selected: picked });
  }
  if (path === "/api/mic-test" && method === "POST") {
    await invoke("test_microphone");
    return json({ success: true });
  }
  if (path === "/api/open-gpu-settings" && method === "POST") {
    await invoke("open_gpu_settings");
    return json({ success: true });
  }
  if (path === "/api/buffer/start") {
    const active = await invoke("set_replay", { active: true });
    return json({ success: true, active });
  }
  if (path === "/api/buffer/stop") {
    const active = await invoke("set_replay", { active: false });
    return json({ success: true, active });
  }
  return json({ error: "yok" }, 404);
}

if (tauri()) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input?.url || "";
    if (url.startsWith("/api") || url.startsWith("/media")) {
      return handle(url, init).catch((error) => json({ success: false, error: String(error?.message || error) }, 500));
    }
    return nativeFetch(input, init);
  };
  const NativeSocket = window.WebSocket;
  window.WebSocket = function BridgeSocket(url, protocols) {
    if (!String(url).includes("/ws")) return new NativeSocket(url, protocols);
    const socket = {
      readyState: 1,
      onopen: null,
      onmessage: null,
      onclose: null,
      close() { this.readyState = 3; },
      send() {},
    };
    setTimeout(() => socket.onopen?.(), 0);
    listen("clip-saved", (event) => {
      socket.onmessage?.({ data: JSON.stringify({ type: "clip:saved", payload: mapClip(event.payload) }) });
    });
    listen("library-changed", () => {
      socket.onmessage?.({ data: JSON.stringify({ type: "library:changed" }) });
    });
    listen("notice", (event) => {
      socket.onmessage?.({ data: JSON.stringify({ type: "notice", message: String(event.payload || "") }) });
    });
    return socket;
  };
}
