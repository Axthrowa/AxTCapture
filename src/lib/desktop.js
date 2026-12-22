import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { track } from './idle';

export const isDesktop = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const call = (command, args) => (isDesktop() ? track(invoke(command, args)) : Promise.reject(new Error('Masaüstü uygulamasında çalışır.')));

export const fileUrl = (path) => (path && isDesktop() ? convertFileSrc(path) : '');

export const desktop = {
  updateClip: (id, patch) => call('update_clip', { id, ...patch }),
  listMics: () => call('list_mics'),
  compressInfo: () => call('compress_library_info'),
  compressStart: () => call('compress_library_start'),
  compressStop: () => call('compress_library_stop'),
  trashList: () => call('trash_list'),
  trashRestore: (ids) => call('trash_restore', { ids }),
  trashPurge: (ids = []) => call('trash_purge', { ids }),
  backupCreate: (projects = true) => call('backup_create', { projects }),
  backupRestore: (withSettings = false) => call('backup_restore', { withSettings }),
  relinkMissing: (folder) => call('relink_missing', { folder }),
  syncLibrary: () => call('sync_library'),
  storageAllowOverwrite: (file) => call('storage_allow_overwrite', { file }),
  pickFolder: () => call('pick_folder'),
  supercut: (matchId, kinds, pre, post) => call('supercut', { matchId, kinds, pre, post }),
  splitSession: (id) => call('split_session', { id }),
  perfStats: () => call('perf_stats'),
  storageAnalysis: () => call('storage_analysis'),
  purgeEditorFiles: (drafts = false) => call('purge_editor_files', { drafts }),
  albums: () => call('albums_list'),
  albumCreate: (name) => call('album_create', { name }),
  albumAdd: (name, ids) => call('album_add', { name, ids }),
  albumRemove: (name, ids) => call('album_remove', { name, ids }),
  albumRename: (name, newName) => call('album_rename', { name, newName }),
  albumDelete: (name) => call('album_delete', { name }),
  albumSet: (name, { order, cover } = {}) => call('album_set', { name, order: order ?? null, cover: cover ?? null }),
  albumExport: (name, folder) => call('album_export', { name, folder }),
  refreshPeople: (id) => call('refresh_people', { id }),
  tagCatalog: () => call('tag_catalog'),
  filmReel: (id) => call('film_reel', { id }),
  storage: () => call('storage_info'),
  reveal: (path) => call('reveal_file', { path }),
  favorite: (id) => call('toggle_favorite', { id }),
  trim: (id, start, end) => call('trim_clip', { id, start, end }),
  exportClips: (ids, folder) => call('export_clips', { ids, folder }),
  cycleGame: () => call('cycle_game'),
};

export function formatBytes(bytes) {
  if (!bytes) return '0 MB';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export function formatClock(total) {
  const seconds = Math.max(0, Math.floor(total || 0));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(value) {
  const at = typeof value === 'number' ? value : Date.parse(value || '');
  if (!at) return '';
  const diff = Math.max(0, (Date.now() - at) / 1000);
  if (diff < 60) return 'az önce';
  if (diff < 3600) return `${Math.floor(diff / 60)} dakika önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} saat önce`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} gün önce`;
  return new Date(at).toLocaleDateString('tr-TR');
}

export function longDate(value) {
  const at = typeof value === 'number' ? value : Date.parse(value || '');
  if (!at) return '';
  return new Date(at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
}

const EVENT_ICON = { kill: '🎯', ace: '👑', clutch: '🔥', assist: '🤝', death: '💀', headshot: '🎯' };

export function eventIcon(clip) {
  if (!clip) return '';
  if (clip.eventType === 'manual' || clip.eventType === 'replay') return '';
  return EVENT_ICON[clip.eventType] || '';
}

// Klibi kim aldı: oyun olayıyla otomatik, sesli komutla ya da kısayolla.
export function clipSource(clip) {
  if (!clip || clip.kind !== 'clip') return '';
  if (clip.eventType === 'voice') return 'voice';
  if (clip.eventType === 'manual' || clip.eventType === 'replay' || !clip.eventType) return 'manual';
  return 'auto';
}

export function eventLabel(clip) {
  if (!clip) return '';
  if (clip.kind === 'session') return 'Uzun kayıt';
  if (clip.kind === 'screenshot') return 'Ekran görüntüsü';
  if (clipSource(clip) === 'voice') return 'Sesli komut klibi';
  if (clipSource(clip) === 'auto') return clip.detail === 'Otomatik düzenleme' ? 'Otomatik düzenleme' : 'Otomatik klip';
  if (clip.kind === 'trim' || clip.kind === 'edit') return 'Düzenleme';
  if (clip.kind === 'montage') return 'Montaj';
  return 'Klip';
}
