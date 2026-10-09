import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors, Trash2, ChevronFirst, ChevronLast, AudioWaveform, Magnet, Square, Play, Pause, Undo2, Redo2,
  ZoomIn, ZoomOut, Maximize2, Camera, Pencil, ChevronDown, FilePlus2, FolderOpen, Save, X, Copy, Snowflake, Info, Sparkles,
} from 'lucide-react';
import HotkeyHelp from './HotkeyHelp';
import { BUILTIN_TEMPLATES, templateFromItems, instantiateUserTemplate } from './templates';
import Preview from './Preview';
import Timeline from './Timeline';
import LeftPanel, { LEFT_TABS } from './LeftPanels';
import RightPanel, { RightRail, rightTabsFor } from './RightPanels';
import RenderDialog from './RenderDialog';
import MontageWizard from './MontageWizard';
import { useProjectStore } from './store';
import {
  newProject, mediaItem, textItem, shapeItem, adjustmentItem, projectDuration, itemEnd, ASPECTS, fmtTime, addTrack,
  overlaps, uid, isVisual, frameSize,
} from './model';
import {
  insertItem, removeItems, splitAt, trimStartTo, trimEndTo, duplicateItems, insertFreeze, detachAudio, patchItem,
  removeEmptyTracks, speedSegment, pasteItems, layoutBlurBackground, layoutFill, layoutSplit,
} from './actions';
import { EFFECT_MAP, defaultParams } from './engine/effects';
import { renderSfx } from './engine/sfx';
import { setThumbSource } from './engine/thumbs';
import { renderStill, audioEntries } from './engine/exporter';
import { kindFromName } from './engine/media';
import { editorApi, onFileDrop, isDesktop, fileUrl } from './api';
import { IconButton } from './ui';
import { textItem as makeText } from './model';

function basename(p) {
  return String(p || '').split(/[\\/]/).pop();
}

function mediaFromClip(clip, info) {
  return {
    path: clip.path,
    url: info?.url || clip.videoUrl || fileUrl(clip.path),
    name: clip.title || basename(clip.path),
    kind: 'video',
    duration: info?.duration || clip.duration || clip.durationSecs || 0,
    width: info?.width || 1920,
    height: info?.height || 1080,
    hasAudio: info ? info.hasAudio : true,
    thumb: clip.thumbnailUrl || '',
    game: clip.game || '',
  };
}

// VFX ve altyazılar en üst izde olmalı
function placeOnTop(p, item, trackName) {
  let project = p;
  let track = trackName ? project.tracks.find((t) => t.kind === 'video' && t.name === trackName) : null;
  if (track && overlaps(project, track.id, item.start, itemEnd(item))) track = null;
  if (!track && !trackName) {
    const top = project.tracks[0];
    if (top?.kind === 'video' && !overlaps(project, top.id, item.start, itemEnd(item))) {
      const contentAbove = project.items.some((i) => i.trackId === top.id);
      if (!contentAbove || project.tracks.filter((t) => t.kind === 'video').length > 1) track = top;
    }
  }
  if (!track) {
    const res = addTrack(project, 'video', 0);
    project = res.project;
    if (trackName) project = { ...project, tracks: project.tracks.map((t) => (t.id === res.trackId ? { ...t, name: trackName } : t)) };
    track = project.tracks.find((t) => t.id === res.trackId);
  }
  const placed = { ...item, trackId: track.id };
  return { project: { ...project, items: [...project.items, placed] }, item: placed };
}

export default function Editor({ clips = [], initialClip, initialLayout, initialProjectId, initialMontage, onExit, onExported }) {
  const [wizard, setWizard] = useState(() => (initialMontage?.length ? { preselected: initialMontage } : null));
  const store = useProjectStore(newProject());
  const { project, commit, undo, redo, canUndo, canRedo, reset } = store;
  const [selection, setSelection] = useState({ type: 'none' });
  const [leftTab, setLeftTab] = useState('library');
  const [rightTab, setRightTab] = useState('project');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(70);
  const [showWave, setShowWave] = useState(true);
  const [snapping, setSnapping] = useState(true);
  const [renderOpen, setRenderOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [library, setLibrary] = useState({ folders: [] });
  const [folderFiles, setFolderFiles] = useState({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [projects, setProjects] = useState([]);
  const [editingName, setEditingName] = useState(false);
  const [masterVolume, setMasterVolumeState] = useState(1);
  const [thumbKey, setThumbKey] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const clipboardRef = useRef([]);
  const playerRef = useRef(null);
  const textFocusRef = useRef(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const timeRef = useRef(0);
  timeRef.current = time;

  const notify = useCallback((msg) => {
    setToast(String(msg));
    clearTimeout(notify.t);
    notify.t = setTimeout(() => setToast(null), 3500);
  }, []);

  const selectedItem = selection.type === 'items' && selection.ids.length === 1 ? project.items.find((i) => i.id === selection.ids[0]) : null;
  const tabs = rightTabsFor(selectedItem, selection);
  const activeRight = tabs.find((t) => t.id === rightTab) ? rightTab : tabs[0].id;

  // ilk açılış
  useEffect(() => {
    editorApi.library().then((lib) => setLibrary({ folders: [], ...lib })).catch(() => {});
    if (initialProjectId) loadProject(initialProjectId);
    else if (initialClip) {
      addClip(initialClip, { time: 0, select: true }).then((id) => {
        // "Dikey kırp": 9:16 proje + bulanık arka plan düzeni
        if (id && initialLayout) layout(initialLayout, id);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // otomatik kayıt
  useEffect(() => {
    if (!isDesktop() || !project.items.length) return undefined;
    const t = setTimeout(() => { editorApi.saveProject(project).catch(() => {}); }, 1200);
    return () => clearTimeout(t);
  }, [project]);

  // seçim değişince uygun sağ sekme
  useEffect(() => {
    if (selection.type === 'transition') setRightTab('transition');
    else if (selectedItem) {
      const ids = rightTabsFor(selectedItem, selection).map((t) => t.id);
      if (!ids.includes(rightTab) || rightTab === 'project') setRightTab(ids[0]);
    } else setRightTab('project');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, selectedItem?.type]);

  // Küçük resimler için o anki kare
  useEffect(() => {
    if (['vfx', 'transitions'].includes(leftTab) || ['filters', 'effects', 'transition'].includes(activeRight)) {
      const canvas = playerRef.current?.canvas;
      setThumbSource(project.items.some(isVisual) ? canvas : null, `${leftTab}-${activeRight}-${Date.now()}`);
      setThumbKey((k) => k + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftTab, activeRight, selectedItem?.id]);

  const seek = useCallback((t) => {
    const d = projectDuration(projectRef.current);
    const v = Math.max(0, Math.min(t, Math.max(d, 0)));
    playerRef.current?.seek(v);
    setTime(v);
  }, []);

  const select = useCallback((id) => setSelection(id ? { type: 'items', ids: [id] } : { type: 'none' }), []);

  // ---------- ekleme işlemleri ----------
  const addToMediaList = (p, media) => {
    if (!media?.path) return p;
    const list = p.media || [];
    if (list.some((m) => m.path === media.path)) return p;
    return { ...p, media: [{ ...media, url: undefined }, ...list].slice(0, 300) };
  };

  // Büyük (1440p+) ya da uzun (5 dk+) videolarda önizleme için düşük çözünürlüklü kopya hazırla
  const ensurePreviewProxy = useCallback((media) => {
    if (media.kind !== 'video' || media.previewUrl || !isDesktop()) return;
    if ((media.height || 0) < 1440 && (media.duration || 0) < 300) return;
    editorApi.previewProxy(media.path).then((proxy) => {
      const previewUrl = fileUrl(proxy);
      commit((p) => ({
        ...p,
        items: p.items.map((i) => (i.media?.path === media.path ? { ...i, media: { ...i.media, previewUrl } } : i)),
      }), { key: `proxy-${media.path}` });
      notify('Önizleme ara kopyası hazır (dışa aktarma özgün dosyayı kullanır)');
    }).catch(() => {});
  }, [commit]);

  const addMedia = useCallback((media, opts = {}) => {
    const at = opts.time ?? timeRef.current;
    ensurePreviewProxy(media);
    const item = mediaItem({ ...media, url: media.url || fileUrl(media.path) }, null, at);
    if (opts.category === 'chroma' && media.kind !== 'audio') {
      item.effects = [{ uid: uid('fx'), type: 'chromaKey', params: defaultParams(EFFECT_MAP.chromaKey), enabled: true }];
    }
    commit((p) => {
      const res = opts.top ? placeOnTop(p, item) : insertItem(p, item, { preferTrack: opts.trackId });
      return addToMediaList(res.project, media);
    });
    if (opts.select !== false) select(item.id);
    return item.id;
  }, [commit, select, ensurePreviewProxy]);

  const probe = async (path, fallback) => {
    try {
      return await editorApi.probe(path);
    } catch (e) {
      if (fallback) return fallback;
      throw e;
    }
  };

  const addClip = async (clip, opts = {}) => {
    let info = null;
    try { info = await editorApi.probe(clip.path); } catch (e) { /* yedek bilgiyle devam */ }
    return addMedia(mediaFromClip(clip, info), opts);
  };

  const addPath = async (path, opts = {}) => {
    const kind = kindFromName(path);
    if (!kind) { notify(`Desteklenmeyen dosya: ${basename(path)}`); return; }
    try {
      const info = await probe(path);
      addMedia(info, opts);
    } catch (e) {
      notify(String(e.message || e));
    }
  };

  const addFile = (file, category) => addPath(file.path, { category, top: category === 'chroma' || category === 'gif' });

  const addText = (preset, animated, opts = {}) => {
    const item = textItem(null, opts.time ?? timeRef.current, preset, animated);
    commit((p) => insertItem(p, item, { preferTrack: opts.trackId }).project);
    select(item.id);
    setTimeout(() => setRightTab('text'), 0);
  };

  const addShape = (kind, opts = {}) => {
    const item = shapeItem(null, opts.time ?? timeRef.current, kind);
    commit((p) => insertItem(p, item, { preferTrack: opts.trackId }).project);
    select(item.id);
  };

  const addAdjustment = ({ effect, filter, anim } = {}, opts = {}) => {
    const item = adjustmentItem(null, opts.time ?? timeRef.current, 3);
    if (effect) {
      item.effects = [{ uid: uid('fx'), type: effect, params: defaultParams(EFFECT_MAP[effect]), enabled: true }];
      item.name = EFFECT_MAP[effect]?.name || 'VFX';
    }
    if (filter) { item.filter = { name: filter, intensity: 1 }; item.name = 'Filtre'; }
    if (anim) { item.anim = { ...item.anim, [anim.slot]: { ...item.anim[anim.slot], type: anim.type } }; item.name = 'Animasyon'; }
    commit((p) => placeOnTop(p, item).project);
    select(item.id);
    setTimeout(() => setRightTab(effect ? 'effects' : filter ? 'filters' : anim ? 'animation' : 'effects'), 0);
  };

  const transitionTarget = (itemId) => {
    const p = projectRef.current;
    if (itemId) return p.items.find((i) => i.id === itemId);
    if (selectedItem && isVisual(selectedItem) && selectedItem.type !== 'adjustment') return selectedItem;
    // oynatma kafasına en yakın kesme noktası
    const t = timeRef.current;
    const cands = p.items.filter((i) => isVisual(i) && i.type !== 'adjustment' && i.start > 0.01 && p.items.some((x) => x.trackId === i.trackId && Math.abs(itemEnd(x) - i.start) < 0.02));
    cands.sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t));
    return cands[0] || null;
  };

  const applyTransition = (type, itemId) => {
    const target = transitionTarget(itemId);
    if (!target) { notify('Geçiş için önce zaman çizelgesinde bir klip seç.'); return; }
    commit((p) => patchItem(p, target.id, (it) => ({ transitionIn: { type, duration: it.transitionIn?.duration || 0.6 } })));
    setSelection({ type: 'transition', itemId: target.id });
  };

  const addSfx = async (id, opts = {}) => {
    try {
      const bytes = await renderSfx(id);
      const info = await editorApi.importBytes(`axt_sfx_${id}.wav`, bytes);
      addMedia({ ...info, name: info.name.replace(/^axt_sfx_/, '') }, opts);
    } catch (e) {
      notify(String(e.message || e));
    }
  };

  const addRecording = async (bytes, startAt) => {
    try {
      const name = `ses_kaydi_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
      const info = await editorApi.importBytes(name, bytes);
      const item = mediaItem({ ...info, name: 'Ses kaydı' }, null, startAt);
      commit((p) => {
        const r = addTrack(p, 'audio');
        const placed = { ...item, trackId: r.trackId };
        return addToMediaList({ ...r.project, items: [...r.project.items, placed] }, info);
      });
      select(item.id);
      notify('Ses kaydı eklendi');
    } catch (e) {
      notify(String(e.message || e));
    }
  };

  const addSubtitles = (entries, offset = 0) => {
    if (!entries.length) return;
    commit((p) => {
      let out = p;
      let track = out.tracks.find((t) => t.name === 'Altyazı');
      if (!track) {
        const r = addTrack(out, 'video', 0);
        out = { ...r.project, tracks: r.project.tracks.map((t) => (t.id === r.trackId ? { ...t, name: 'Altyazı' } : t)) };
        track = out.tracks.find((t) => t.id === r.trackId);
      }
      const existing = out.items.find((i) => i.subtitle);
      const style = existing?.text;
      const items = entries.map((e) => {
        const it = makeText(track.id, offset + e.start, 'subtitle', false, Math.max(0.2, e.end - e.start));
        it.subtitle = true;
        it.text = { ...(style || it.text), content: e.text };
        it.name = e.text.split('\n')[0].slice(0, 40);
        it.transform = existing ? { ...existing.transform } : { ...it.transform, y: 0.86 };
        return it;
      }).filter((it) => !overlaps({ items: out.items }, track.id, it.start, itemEnd(it)));
      return { ...out, items: [...out.items, ...items] };
    });
    setLeftTab('subtitles');
  };

  const removeSubtitles = () => commit((p) => removeEmptyTracks(removeItems(p, p.items.filter((i) => i.subtitle).map((i) => i.id))));
  // Tüm altyazılara ortak stil (ör. kelime vurgulu)
  const styleSubtitles = (patch) => commit((p) => ({ ...p, items: p.items.map((i) => (i.subtitle ? { ...i, text: { ...i.text, ...patch } } : i)) }));
  const updateSubtitle = (id, content) => commit((p) => patchItem(p, id, (it) => ({ text: { ...it.text, content }, name: content.split('\n')[0].slice(0, 40) })), { key: `sub-${id}` });

  const autoSubtitles = async (language) => {
    const p = projectRef.current;
    const audio = audioEntries(p);
    if (!audio.length) throw new Error('Zaman çizelgesinde ses yok.');
    const segs = await editorApi.transcribe({ audio, duration: projectDuration(p), language });
    if (!segs.length) throw new Error('Konuşma bulunamadı.');
    addSubtitles(segs.map((s) => ({ start: s.start, end: s.end, text: s.text.trim() })), 0);
    notify(`${segs.length} altyazı eklendi`);
  };

  // ---------- kütüphane klasörleri ----------
  const saveLib = (lib) => { setLibrary(lib); editorApi.saveLibrary(lib).catch(() => {}); };
  const scanFolder = async (path) => {
    try {
      const files = await editorApi.scanFolder(path);
      setFolderFiles((f) => ({ ...f, [path]: files }));
    } catch (e) {
      setFolderFiles((f) => ({ ...f, [path]: [] }));
      notify(String(e.message || e));
    }
  };
  const addFolder = async (category) => {
    try {
      const path = await editorApi.pickFolder();
      if (!path) return;
      if (library.folders.some((f) => f.path === path && f.category === category)) return;
      saveLib({ ...library, folders: [...library.folders, { path, category, name: basename(path) }] });
      scanFolder(path);
    } catch (e) { notify(String(e.message || e)); }
  };
  const removeFolder = (path) => saveLib({ ...library, folders: library.folders.filter((f) => f.path !== path) });

  const importFiles = async (filter, category) => {
    try {
      const paths = await editorApi.pickFiles(filter);
      for (const path of paths || []) {
        const info = await probe(path).catch((e) => { notify(String(e.message || e)); return null; });
        if (!info) continue;
        if (category) addMedia(info, { category, top: true });
        else commit((p) => addToMediaList(p, info), { history: false });
      }
    } catch (e) { notify(String(e.message || e)); }
  };

  // Dosya sürükle-bırak (işletim sisteminden)
  useEffect(() => onFileDrop(async (payload) => {
    const paths = payload?.paths || [];
    for (const path of paths) {
      const kind = kindFromName(path);
      if (!kind) continue;
      // eslint-disable-next-line no-await-in-loop
      await addPath(path, { top: kind === 'image' || kind === 'gif' });
    }
  }), []); // eslint-disable-line

  // ---------- düzenleme işlemleri ----------
  const selectedIds = selection.type === 'items' ? selection.ids : [];
  const doSplit = () => commit((p) => splitAt(p, timeRef.current, selectedIds.length ? selectedIds : null));
  const doDelete = () => {
    if (selection.type === 'transition') {
      commit((p) => patchItem(p, selection.itemId, { transitionIn: null }));
      setSelection({ type: 'none' });
      return;
    }
    if (!selectedIds.length) return;
    commit((p) => removeEmptyTracks(removeItems(p, selectedIds)));
    setSelection({ type: 'none' });
  };
  const targetsAtPlayhead = () => (selectedIds.length ? selectedIds : projectRef.current.items.filter((i) => timeRef.current > i.start && timeRef.current < itemEnd(i)).map((i) => i.id));
  const doTrimStart = () => commit((p) => targetsAtPlayhead().reduce((acc, id) => trimStartTo(acc, id, timeRef.current), p));
  const doTrimEnd = () => commit((p) => targetsAtPlayhead().reduce((acc, id) => trimEndTo(acc, id, timeRef.current), p));
  const duplicate = (ids) => {
    const r = duplicateItems(projectRef.current, ids);
    commit(r.project);
    if (r.created.length) setSelection({ type: 'items', ids: r.created });
  };
  const doFreeze = (id, seconds) => {
    const r = insertFreeze(projectRef.current, id, timeRef.current, seconds);
    commit(r.project);
    if (r.item) select(r.item.id);
  };

  const onDropPayload = (payload, at) => {
    const opts = { time: at.fromPreview ? timeRef.current : at.time, trackId: at.trackId };
    switch (payload.kind) {
      case 'clip': addClip(payload.clip, opts); break;
      case 'media': addMedia(payload.media, opts); break;
      case 'file': addPath(payload.file.path, { ...opts, category: payload.category }); break;
      case 'sfx': addSfx(payload.id, opts); break;
      case 'text': addText(payload.preset, payload.animated, opts); break;
      case 'shape': addShape(payload.shape, opts); break;
      case 'vfx': addAdjustment({}, opts); break;
      case 'effect':
        if (at.itemId) {
          commit((p) => patchItem(p, at.itemId, (it) => ({ effects: [...(it.effects || []), { uid: uid('fx'), type: payload.id, params: defaultParams(EFFECT_MAP[payload.id]), enabled: true }] })));
          select(at.itemId); setRightTab('effects');
        } else addAdjustment({ effect: payload.id }, opts);
        break;
      case 'filter':
        if (at.itemId) { commit((p) => patchItem(p, at.itemId, { filter: { name: payload.id, intensity: 1 } })); select(at.itemId); setRightTab('filters'); } else addAdjustment({ filter: payload.id }, opts);
        break;
      case 'anim':
        if (at.itemId) {
          commit((p) => patchItem(p, at.itemId, (it) => ({ anim: { ...(it.anim || {}), [payload.slot]: { ...(it.anim?.[payload.slot] || { duration: 0.5, speed: 1 }), type: payload.id } } })));
          select(at.itemId); setRightTab('animation');
        } else addAdjustment({ anim: { slot: payload.slot, type: payload.id } }, opts);
        break;
      case 'transition':
        if (at.itemId) applyTransition(payload.id, at.itemId);
        else notify('Geçişi bir klibin üzerine bırak.');
        break;
      default:
        break;
    }
  };

  // ---------- pano ----------
  const copySelection = (cut = false) => {
    const p = projectRef.current;
    const items = p.items.filter((i) => selectedIds.includes(i.id));
    if (!items.length) return;
    clipboardRef.current = items.map((i) => structuredClone(i));
    if (cut) {
      commit((pr) => removeEmptyTracks(removeItems(pr, selectedIds)));
      setSelection({ type: 'none' });
    }
    notify(`${items.length} öğe ${cut ? 'kesildi' : 'kopyalandı'}`);
  };
  const paste = () => {
    if (!clipboardRef.current.length) return;
    const r = pasteItems(projectRef.current, clipboardRef.current, timeRef.current);
    commit(r.project);
    if (r.created.length) setSelection({ type: 'items', ids: r.created });
  };

  // ---------- şablonlar ----------
  const applyTemplate = async (tpl) => {
    const t = timeRef.current;
    const p0 = projectRef.current;
    const video = (selectedItem?.type === 'video' && selectedItem)
      || p0.items.find((i) => i.type === 'video' && t >= i.start && t < itemEnd(i));
    if (tpl.needsVideo && !video) { notify('Bu şablon için oynatma kafasının altında bir video olmalı.'); return; }
    let plan;
    if (tpl.user) plan = { items: instantiateUserTemplate(tpl, t), sfx: [] };
    else plan = tpl.build({ t, video, aspect: p0.aspect });
    commit((p) => {
      let out = p;
      if (plan.slowmo) out = speedSegment(out, plan.slowmo.id, plan.slowmo.at, plan.slowmo.len, plan.slowmo.speed).project;
      if (plan.freeze) out = insertFreeze(out, plan.freeze.id, plan.freeze.at, plan.freeze.seconds).project;
      for (const it of plan.items || []) {
        if (it.type === 'adjustment' || it.type === 'text' || it.type === 'shape' || it.type === 'image' || it.type === 'gif') out = placeOnTop(out, it).project;
        else out = insertItem(out, it).project;
        if (it.media?.path) out = addToMediaList(out, it.media);
      }
      return out;
    });
    for (const s of plan.sfx || []) {
      // eslint-disable-next-line no-await-in-loop
      await addSfx(s.id, { time: Math.max(0, s.at), select: false });
    }
    notify(`Şablon uygulandı: ${tpl.name}`);
  };
  const userTemplates = library.templates || [];
  const saveTemplate = (name) => {
    const items = projectRef.current.items.filter((i) => selectedIds.includes(i.id));
    if (!items.length) { notify('Önce zaman çizelgesinde şablona eklenecek öğeleri seç (Ctrl ile çoklu seçim).'); return; }
    const tpl = templateFromItems(name || `Şablonum ${userTemplates.length + 1}`, items);
    saveLib({ ...library, templates: [tpl, ...userTemplates] });
    notify('Şablon kaydedildi');
  };
  const deleteTemplate = (id) => saveLib({ ...library, templates: userTemplates.filter((x) => x.id !== id) });

  // ---------- dikey düzenler ----------
  const layout = (kind, id) => {
    const target = id || selectedItem?.id;
    if (!target) { notify('Önce bir video seç.'); return; }
    commit((p) => {
      const base = p.aspect === 'landscape' || p.aspect === 'cinema' ? { ...p, aspect: 'portrait' } : p;
      if (kind === 'blur') return layoutBlurBackground(base, target);
      if (kind === 'fill') return layoutFill(base, target);
      if (kind === 'split') return layoutSplit(base, target, frameSize(base.aspect, 1080));
      return base;
    });
  };

  // ---------- kısayollar ----------
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const fps = projectRef.current.fps || 60;
      if (e.code === 'Space') { e.preventDefault(); playerRef.current?.toggle(); }
      else if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); if (selectedIds.length) duplicate(selectedIds); }
      else if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(false); }
      else if (ctrl && e.key.toLowerCase() === 'x') { e.preventDefault(); copySelection(true); }
      else if (ctrl && e.key.toLowerCase() === 'v') { e.preventDefault(); paste(); }
      else if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); doSplit(); }
      else if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelection({ type: 'items', ids: projectRef.current.items.map((i) => i.id) }); }
      else if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) { e.preventDefault(); setHelpOpen((v) => !v); }
      else if (e.key.toLowerCase() === 'm' && !ctrl && selectedIds.length) { commit((p) => selectedIds.reduce((acc, id) => patchItem(acc, id, (it) => ({ muted: !it.muted })), p)); }
      else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); editorApi.saveProject(projectRef.current).then(() => notify('Proje kaydedildi')).catch((x) => notify(String(x))); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); doDelete(); }
      else if (e.key.toLowerCase() === 's' && !ctrl) doSplit();
      else if (e.key.toLowerCase() === 'q' && !ctrl) doTrimStart();
      else if (e.key.toLowerCase() === 'w' && !ctrl) doTrimEnd();
      else if (e.key === 'ArrowLeft') { e.preventDefault(); seek(timeRef.current - (e.shiftKey ? 1 : 1 / fps)); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); seek(timeRef.current + (e.shiftKey ? 1 : 1 / fps)); }
      else if (e.key === 'Home') seek(0);
      else if (e.key === 'End') seek(projectDuration(projectRef.current));
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(600, z * 1.25));
      else if (e.key === '-') setZoom((z) => Math.max(4, z / 1.25));
      else if (e.key === 'Escape') { if (helpOpen) setHelpOpen(false); else setSelection({ type: 'none' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const fitZoom = () => {
    const d = projectDuration(project);
    const w = (document.body.clientWidth || 1200) - 120;
    setZoom(Math.max(4, Math.min(600, d > 0 ? w / d : 70)));
  };

  const snapshot = async () => {
    try {
      const bytes = await renderStill(project, timeRef.current, 1080);
      await editorApi.saveSnapshot(bytes, `${project.name}-${fmtTime(timeRef.current).replace(/[:.]/g, '-')}.png`);
      notify('Kare ekran görüntülerine kaydedildi');
    } catch (e) { notify(String(e.message || e)); }
  };

  const openMenu = async () => {
    setMenuOpen((o) => !o);
    try { setProjects(await editorApi.projects()); } catch (e) { setProjects([]); }
  };
  const loadProject = async (id) => {
    try {
      const p = await editorApi.loadProject(id);
      const fixed = { ...p, items: p.items.map((i) => (i.media ? { ...i, media: { ...i.media, url: fileUrl(i.media.path) } } : i)) };
      reset(fixed);
      setSelection({ type: 'none' });
      seek(0);
      setMenuOpen(false);
    } catch (e) { notify(String(e.message || e)); }
  };

  const exit = async () => {
    playerRef.current?.pause();
    if (project.items.length) await editorApi.saveProject(project).catch(() => {});
    onExit?.();
  };

  const duration = projectDuration(project);
  const imported = useMemo(() => (project.media || []).map((m) => ({ ...m, url: fileUrl(m.path) })), [project.media]);
  const setMasterVolume = (v) => { setMasterVolumeState(v); playerRef.current?.setMasterVolume(v); };

  const ctx = {
    project, clips, imported, library, folderFiles, scanFolder, addFolder, removeFolder, importFiles,
    addMedia, addClip, addFile, addText, addShape, addAdjustment, applyTransition, addSfx, addRecording,
    addSubtitles, removeSubtitles, updateSubtitle, styleSubtitles, autoSubtitles, notify, setLeft: setLeftTab,
    player: playerRef.current, time, seek, select, insertFreeze: doFreeze, detachAudio: (id) => commit((p) => detachAudio(p, id)),
    duplicate, masterVolume, setMasterVolume, thumbKey,
    templates: BUILTIN_TEMPLATES, userTemplates, applyTemplate, saveTemplate, deleteTemplate, selectedCount: selectedIds.length,
    layout, copySelection, paste, canPaste: clipboardRef.current.length > 0,
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#0e0e10] text-white select-none" style={{ fontFamily: '"Segoe UI Variable", "Segoe UI", sans-serif' }}>
      {/* Üst çubuk */}
      <header className="h-12 shrink-0 flex items-center gap-3 px-3 border-b border-white/5 relative">
        <div className="relative">
          <button onClick={openMenu} className="flex items-center gap-1 h-8 px-2 rounded-md hover:bg-white/10">
            <span className="w-6 h-6 rounded-md bg-gradient-to-br from-lime-300 to-emerald-500 flex items-center justify-center text-[10px] font-black text-black">AxT</span>
            <ChevronDown className="w-3.5 h-3.5 text-white/60" />
          </button>
          {menuOpen && (
            <div className="absolute top-10 left-0 w-72 rounded-xl bg-[#1c1c20] ring-1 ring-white/10 shadow-2xl p-1.5 z-50">
              <button onClick={() => { reset(newProject()); setSelection({ type: 'none' }); seek(0); setMenuOpen(false); }} className="w-full flex items-center gap-2 h-8 px-2 rounded-md hover:bg-white/10 text-[12px]"><FilePlus2 className="w-3.5 h-3.5" /> Yeni proje</button>
              <button onClick={() => { setWizard({ preselected: [] }); setMenuOpen(false); }} className="w-full flex items-center gap-2 h-8 px-2 rounded-md hover:bg-white/10 text-[12px]"><Sparkles className="w-3.5 h-3.5" /> Montaj sihirbazı</button>
              <button onClick={() => { editorApi.saveProject(project).then(() => notify('Proje kaydedildi')).catch((e) => notify(String(e))); setMenuOpen(false); }} className="w-full flex items-center gap-2 h-8 px-2 rounded-md hover:bg-white/10 text-[12px]"><Save className="w-3.5 h-3.5" /> Projeyi kaydet</button>
              <div className="px-2 pt-2 pb-1 text-[10px] font-bold text-white/40">SON PROJELER</div>
              <div className="max-h-72 overflow-y-auto">
                {projects.length === 0 && <div className="px-2 py-2 text-[11px] text-white/40">Kayıtlı proje yok.</div>}
                {projects.map((pr) => (
                  <div key={pr.id} className="group flex items-center gap-2 h-8 px-2 rounded-md hover:bg-white/10">
                    <button onClick={() => loadProject(pr.id)} className="flex-1 text-left text-[12px] truncate flex items-center gap-2"><FolderOpen className="w-3.5 h-3.5 text-white/40" /> {pr.name}</button>
                    <button onClick={async () => { await editorApi.deleteProject(pr.id).catch(() => {}); setProjects(await editorApi.projects().catch(() => [])); }} className="opacity-0 group-hover:opacity-100 text-white/40 hover:text-red-400"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <Pencil className="w-3.5 h-3.5 text-white/50" />
          {editingName ? (
            <input autoFocus defaultValue={project.name} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v) commit((p) => ({ ...p, name: v })); setEditingName(false); }}
              className="h-7 w-64 rounded bg-black/40 px-2 text-[13px] outline-none" />
          ) : (
            <button onClick={() => setEditingName(true)} className="text-[13px] font-semibold text-white/90 truncate max-w-[320px]">{project.name}</button>
          )}
        </div>
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2">
          <select value={project.aspect} onChange={(e) => commit((p) => ({ ...p, aspect: e.target.value }))} className="h-8 rounded-md bg-[#18181b] border border-white/10 px-3 text-[12px] font-semibold outline-none">
            {Object.entries(ASPECTS).map(([k, a]) => <option key={k} value={k}>{a.label}</option>)}
          </select>
          <IconButton icon={Camera} title="Bu kareyi görüntü olarak kaydet" onClick={snapshot} />
        </div>
        <div className="flex-1" />
        <button onClick={exit} className="h-8 px-4 rounded-md bg-white/10 hover:bg-white/15 text-[12px] font-semibold">Çıkış</button>
        <button onClick={() => { playerRef.current?.pause(); setRenderOpen(true); }} disabled={!project.items.length} className="h-8 px-4 rounded-md bg-[#c6f432] hover:bg-[#d4ff4a] text-black text-[12px] font-bold disabled:opacity-40">Videoyu oluştur</button>
      </header>

      {/* Orta alan */}
      <div className="flex-1 min-h-0 flex gap-2 p-2 pb-0">
        <nav className="w-[64px] shrink-0 flex flex-col items-center gap-1 pt-1">
          {LEFT_TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setLeftTab(leftTab === t.id ? null : t.id)} className={`w-[60px] py-2 rounded-lg flex flex-col items-center gap-1 ${leftTab === t.id ? 'bg-white/10 text-white' : 'text-white/55 hover:text-white'}`}>
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-semibold">{t.label}</span>
              </button>
            );
          })}
        </nav>
        {leftTab && <LeftPanel tab={leftTab} ctx={ctx} onClose={() => setLeftTab(null)} />}
        <Preview
          project={project}
          onPlayer={(p) => { playerRef.current = p; }}
          selection={selection}
          setSelection={setSelection}
          commit={commit}
          playing={playing}
          onDropPayload={onDropPayload}
          onError={(e) => notify(`Önizleme hatası: ${e}`)}
          onTime={(t) => setTime(t)}
          onPlayState={setPlaying}
          onEditText={() => { setRightTab('text'); setTimeout(() => textFocusRef.current?.focus(), 50); }}
        />
        {rightTab !== null && (
          <RightPanel tab={activeRight} item={selectedItem} selection={selection} project={project} commit={commit} ctx={ctx} textFocusRef={textFocusRef} onClose={() => setSelection({ type: 'none' })} />
        )}
        <RightRail tabs={tabs} active={activeRight} onSelect={setRightTab} />
      </div>

      {/* Araç çubuğu */}
      <div className="h-12 shrink-0 flex items-center gap-1 px-3 mt-2 border-y border-white/5 bg-[#121214]">
        <IconButton icon={Scissors} title="Böl (S)" onClick={doSplit} />
        <IconButton icon={Trash2} title="Sil (Del)" onClick={doDelete} disabled={!selectedIds.length && selection.type !== 'transition'} />
        <IconButton icon={ChevronFirst} title="Başı oynatma kafasına kırp (Q)" onClick={doTrimStart} />
        <IconButton icon={ChevronLast} title="Sonu oynatma kafasına kırp (W)" onClick={doTrimEnd} />
        <IconButton icon={Copy} title="Çoğalt (Ctrl+D)" onClick={() => selectedIds.length && duplicate(selectedIds)} disabled={!selectedIds.length} />
        <IconButton icon={Snowflake} title="1 sn kare dondur" onClick={() => selectedItem?.type === 'video' && doFreeze(selectedItem.id, 1)} disabled={selectedItem?.type !== 'video'} />
        <div className="w-px h-5 bg-white/10 mx-1" />
        <IconButton icon={AudioWaveform} title="Ses dalgalarını göster" active={showWave} onClick={() => setShowWave((v) => !v)} />
        <IconButton icon={Magnet} title="Mıknatıs (yapıştırma)" active={snapping} onClick={() => setSnapping((v) => !v)} />
        <div className="flex-1 flex items-center justify-center gap-2">
          <IconButton icon={Square} title="Durdur ve başa dön" onClick={() => { playerRef.current?.pause(); seek(0); }} />
          <button onClick={() => playerRef.current?.toggle()} className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition">
            {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <div className="text-[12px] font-mono text-white/80 w-36 text-center">{fmtTime(time)} / {fmtTime(duration)}</div>
        </div>
        <IconButton icon={Undo2} title="Geri al (Ctrl+Z)" onClick={undo} disabled={!canUndo} />
        <IconButton icon={Redo2} title="Yinele (Ctrl+Y)" onClick={redo} disabled={!canRedo} />
        <div className="w-px h-5 bg-white/10 mx-1" />
        <IconButton icon={Info} title="Kısayollar (?)" onClick={() => setHelpOpen(true)} />
        <IconButton icon={Maximize2} title="Sığdır" onClick={fitZoom} />
        <IconButton icon={ZoomOut} title="Uzaklaştır (-)" onClick={() => setZoom((z) => Math.max(4, z / 1.25))} />
        <IconButton icon={ZoomIn} title="Yakınlaştır (+)" onClick={() => setZoom((z) => Math.min(600, z * 1.25))} />
      </div>

      {/* Zaman çizelgesi */}
      <div className="h-[34%] min-h-[180px] shrink-0 flex flex-col">
        <Timeline
          project={project}
          time={time}
          zoom={zoom}
          setZoom={setZoom}
          selection={selection}
          setSelection={setSelection}
          commit={commit}
          onSeek={seek}
          onDropPayload={onDropPayload}
          showWave={showWave}
          snapping={snapping}
          playing={playing}
        />
      </div>

      {toast && (
        <div className="fixed bottom-6 right-6 z-[300] px-4 py-3 rounded-xl bg-[#1c1c1f] ring-1 ring-white/10 shadow-2xl text-[12px] font-semibold flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-[#c6f432]" /> {toast}
        </div>
      )}
      {helpOpen && <HotkeyHelp onClose={() => setHelpOpen(false)} />}
      {wizard && (
        <MontageWizard
          clips={clips}
          preselected={wizard.preselected}
          notify={notify}
          onClose={() => setWizard(null)}
          onBuilt={(p) => {
            reset(p);
            setSelection({ type: 'none' });
            seek(0);
            setWizard(null);
          }}
        />
      )}
      {renderOpen && (
        <RenderDialog
          project={project}
          defaultGame={project.items.find((i) => i.media?.game)?.media.game || ''}
          selectionRange={selectedIds.length ? { start: Math.min(...project.items.filter((i) => selectedIds.includes(i.id)).map((i) => i.start)), end: Math.max(...project.items.filter((i) => selectedIds.includes(i.id)).map((i) => itemEnd(i))) } : null}
          onClose={() => setRenderOpen(false)}
          onDone={(clip) => onExported?.(clip)}
        />
      )}
    </div>
  );
}
