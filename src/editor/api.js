// Editörün masaüstü (Rust) komutları.
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { onEvent } from '../lib/events';
import { track } from '../lib/idle';

export const isDesktop = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// options: ham veri gönderen komutlarda başlıklar (x-token, x-name) — mutlaka iletilmeli
const call = (cmd, args, options) => (isDesktop() ? track(invoke(cmd, args, options)) : Promise.reject(new Error('Bu özellik masaüstü uygulamasında çalışır.')));

export const fileUrl = (path) => (path && isDesktop() ? convertFileSrc(path) : path || '');

export function withUrl(info) {
  if (!info) return info;
  return { ...info, url: fileUrl(info.path) };
}

const enc = (s) => encodeURIComponent(s);

export const editorApi = {
  probe: async (path) => withUrl(await call('editor_probe', { path })),
  pickFiles: (filter) => call('editor_pick_files', { filter: filter || 'all' }),
  pickFolder: () => call('pick_folder'),
  importBytes: async (name, bytes) => withUrl(await call('editor_import_bytes', bytes, { headers: { 'x-name': enc(name) } })),
  waveform: (path, stream = 0) => call('editor_waveform', { path, stream: stream || 0 }),
  audioStream: (path, stream) => call('editor_audio_stream', { path, stream: stream || 0 }),
  filmstrip: (path) => call('editor_filmstrip', { path }),
  proxy: (path, start, end, maxW, maxH) => call('editor_proxy', { path, start, end, maxW, maxH }),
  previewProxy: (path) => call('editor_preview_proxy', { path }),
  reverse: (path, start, end) => call('editor_reverse', { path, start, end }),
  jobOpen: (title) => call('job_open', { kind: 'export', title }),
  jobReport: (id, value, detail) => call('job_report', { id, value, detail }),
  jobCancel: (id) => call('job_cancel', { id }),
  jobClose: (id, error = null) => call('job_close', { id, error }),
  renderBegin: (spec) => call('editor_render_begin', { spec }),
  renderChunk: (token, bytes) => call('editor_render_chunk', bytes, { headers: { 'x-token': token } }),
  renderFinish: (args) => call('editor_render_finish', { args }),
  renderCancel: (token) => call('editor_render_cancel', { token }),
  saveSnapshot: (bytes, name) => call('editor_save_snapshot', bytes, { headers: { 'x-name': enc(name) } }),
  projects: () => call('editor_projects_list'),
  saveProject: (project) => call('editor_project_save', { id: project.id, data: JSON.stringify(project) }),
  loadProject: async (id) => JSON.parse(await call('editor_project_load', { id })),
  deleteProject: (id) => call('editor_project_delete', { id }),
  library: async () => {
    try { return JSON.parse(await call('editor_library_get')); } catch (e) { return { folders: [] }; }
  },
  saveLibrary: (lib) => call('editor_library_save', { data: JSON.stringify(lib) }),
  scanFolder: async (path) => (await call('editor_scan_folder', { path })).map(withUrl),
  whisperStatus: () => call('editor_whisper_status'),
  whisperInstall: (model) => call('editor_whisper_install', { model: model || 'base' }),
  transcribe: (args) => call('editor_transcribe', { args }),
  paths: () => call('editor_paths'),
  reveal: (path) => call('reveal_file', { path }),
  // FAZ C1: varlıklar
  assetSearch: (args) => call('assets_search', { args }),
  assetFetch: (args) => call('assets_fetch', { args }),
  assetManifest: (url) => call('assets_manifest', { url }),
  assetInstalled: () => call('assets_installed'),
  assetInstall: (pack) => call('assets_install', { pack }),
  assetRemove: (id) => call('assets_remove', { id }),
};

export function onProgress(handler) {
  if (!isDesktop()) return () => {};
  return onEvent('editor-progress', (e) => handler(e.payload));
}

export function onAssetProgress(handler) {
  if (!isDesktop()) return () => {};
  return onEvent('assets-progress', (e) => handler(e.payload));
}

export function onFileDrop(handler) {
  if (!isDesktop()) return () => {};
  return onEvent('tauri://drag-drop', (e) => handler(e.payload));
}
