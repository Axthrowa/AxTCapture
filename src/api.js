import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export const isDesktop = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const demo = {
  settings: {
    bufferSeconds: 60,
    clipSeconds: 30,
    fps: 60,
    bitrateMbps: 20,
    captureCursor: true,
    outputDir: "Videolar\\AxTCapture",
  },
  live: {
    mode: "idle",
    game: "",
    process: "",
    hwnd: 0,
    bufferSeconds: 0,
    sessionSeconds: 0,
    message: "Masaüstü önizleme. Kayıt, uygulama içinden oyun penceresine kilitlenir.",
    bookmarks: [],
  },
  clips: [],
  ffmpeg: false,
};

export async function snapshot() {
  if (!isDesktop()) return demo;
  return invoke("snapshot");
}

export async function listWindows() {
  if (!isDesktop()) return [];
  return invoke("list_windows");
}

export function onEvent(name, handler) {
  if (!isDesktop()) return () => {};
  let unlisten = () => {};
  listen(name, handler).then((fn) => {
    unlisten = fn;
  });
  return () => unlisten();
}

export const api = {
  selectWindow: (hwnd) => invoke("select_window", { hwnd }),
  saveSettings: (settings) => invoke("save_settings", { settings }),
  startReplay: () => invoke("start_replay"),
  startSession: () => invoke("start_session"),
  stop: () => invoke("stop_capture"),
  saveClip: (seconds) => invoke("save_instant_clip", { seconds }),
  bookmark: (label) => invoke("add_bookmark", { label }),
  screenshot: () => invoke("take_screenshot"),
  trim: (id, start, end) => invoke("trim_clip", { id, start, end }),
  remove: (id) => invoke("delete_clip", { id }),
  installHooks: () => invoke("install_game_hooks"),
  mark: (kind) => invoke("mark_moment", { kind }),
  favorite: (id) => invoke("toggle_favorite", { id }),
  exportEdit: (payload) => invoke("export_edit", payload),
  stats: () => invoke("studio_stats"),
  montage: (ids) => invoke("make_montage", { ids }),
  saveNote: (id, note) => invoke("save_coach_note", { id, note }),
  storeYoutube: (token) => invoke("store_youtube_token", { token }),
  toggleLiveOverlay: (active) => invoke("toggle_live_overlay", { active }),
};

export function mediaUrl(path) {
  if (!path || !isDesktop()) return "";
  return convertFileSrc(path);
}

export function formatClock(total) {
  const seconds = Math.max(0, Math.floor(total || 0));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
