import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors, Trash2, ChevronFirst, ChevronLast, AudioWaveform, Magnet, Square, Play, Pause, Undo2, Redo2,
  ZoomIn, ZoomOut, Maximize2, Camera, Pencil, ChevronDown, FilePlus2, FolderOpen, Save, X, Copy, Snowflake, Info, Sparkles, ListX, AlignHorizontalJustifyStart, Bookmark,
  Link2, LogIn, LogOut, ArrowUpFromLine, Rewind, FastForward,
} from 'lucide-react';
import HotkeyHelp from './HotkeyHelp';
import { BUILTIN_TEMPLATES, templateFromItems, instantiateUserTemplate } from './templates';
import Preview from './Preview';
import Timeline, { timecode } from './Timeline';
import { TOOLS, closeGap, editPoint, liftRange, extractRange, toggleEnabled } from './timelineTools';
import LeftPanel, { LEFT_TABS } from './LeftPanels';
import RightPanel, { RightRail, rightTabsFor } from './RightPanels';
import RenderDialog from './RenderDialog';
import MontageWizard from './MontageWizard';
import { useProjectStore } from './store';
import {
  newProject, mediaItem, textItem, shapeItem, adjustmentItem, projectDuration, itemEnd, ASPECTS, fmtTime, addTrack,
  overlaps, uid, isVisual, frameSize, splittableStreams,
} from './model';
import {
  insertItem, removeItems, fitAudioToVideo, rippleDelete, closeGaps, applyReverse, undoReverse, reverseSegment, addMarker, removeMarker, jumpTarget, pasteStyle, splitAt, trimStartTo, trimEndTo, duplicateItems, insertFreeze, detachAudio, patchItem,
  removeEmptyTracks, speedSegment, pasteItems, layoutBlurBackground, layoutFill, layoutSplit,
  cohortIds, groupItems, ungroupItems, unlinkItems, relinkItems,
} from './actions';
import { EFFECT_MAP, defaultParams } from './engine/effects';
import { renderSfx, renderMusic, musicBeats, MUSIC } from './engine/sfx';
import { setThumbSource } from './engine/thumbs';
import { renderStill, audioEntries } from './engine/exporter';
import { kindFromName, decodeGif } from './engine/media';
import { detectKeyColor } from './engine/keycolor';
import { presetEffects } from './engine/vfxPresets';
import { TRANSITIONS } from './engine/transitions';
import { editorApi, onFileDrop, isDesktop, fileUrl } from './api';
import { IconButton } from './ui';
import { textItem as makeText, upgradeProject } from './model';
import logo from '../assets/logo.png';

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
    audioStreams: info?.audioStreams || [],
    thumb: clip.thumbnailUrl || '',
    game: clip.game || '',
    // Oyun olayları (kill, ölüm…) zaman çizelgesinde işaret olarak görünür; , / . ile atlanır
    events: (clip.markers || []).filter((m) => Number.isFinite(m.seconds)).map((m) => ({ seconds: m.seconds, kind: m.kind, label: m.label })),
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
  const [tool, setTool] = useState('select'); // Premiere araçları (V, A, B, N, R, C, Y, U, H)
  const [inOut, setInOut] = useState(null); // { a, b } giriş / çıkış noktaları
  const [linkSel, setLinkSel] = useState(true); // bağlı seçim
  const [shuttle, setShuttle] = useState(1); // JKL hızı
  const [tlH, setTlH] = useState(() => { try { return Number(localStorage.getItem('axt-tl-h')) || 300; } catch { return 300; } });
  const startTlResize = (e) => {
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = tlH;
    let h = h0;
    const move = (ev) => { h = Math.max(160, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0))); setTlH(h); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try { localStorage.setItem('axt-tl-h', String(Math.round(h))); } catch {}
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const [saveState, setSaveState] = useState({ dirty: false, at: null });
  const styleRef = useRef(null);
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
    setSaveState((s) => ({ ...s, dirty: true }));
    const t = setTimeout(() => {
      editorApi.saveProject(project).then(() => setSaveState({ dirty: false, at: new Date() })).catch(() => setSaveState((s) => ({ ...s, error: true })));
    }, 1200);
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
    // Ayrı kaydedilmiş sesler (oyun / Discord / mikrofon): her biri kendi ses izine, videoya bağlı.
    const streams = media.kind === 'video' && projectRef.current.splitAudio !== false ? splittableStreams(media) : [];
    const audios = [];
    if (streams.length) {
      const group = uid('lg');
      item.linkGroup = group;
      item.muted = true;
      item.audioSplit = true;
      const base = media.name || 'Klip';
      for (const s of streams) {
        const label = s.kind === 'game' && media.game ? media.game : s.label;
        const a = mediaItem({ ...media, kind: 'audio', url: media.url || fileUrl(media.path) }, null, at);
        Object.assign(a, { name: `${base} - ${label}`, stream: s.index, sourceKind: s.kind, sourceLabel: label, linkGroup: group, muted: !!s.mutedByDefault });
        audios.push(a);
      }
    }
    commit((p) => {
      const res = opts.top ? placeOnTop(p, item) : insertItem(p, item, { preferTrack: opts.trackId });
      let out = res.project;
      for (const a of audios) {
        // Kaynağa göre adlandırılmış boş iz varsa onu kullan, yoksa yeni iz aç
        const named = out.tracks.find((t) => t.kind === 'audio' && t.source === a.sourceKind && !overlaps(out, t.id, a.start, itemEnd(a)));
        if (named) {
          out = insertItem(out, a, { preferTrack: named.id }).project;
          continue;
        }
        const free = out.tracks.find((t) => t.kind === 'audio' && !t.source && !overlaps(out, t.id, a.start, itemEnd(a)));
        let trackId = free?.id;
        if (!trackId) {
          const added = addTrack(out, 'audio');
          out = added.project;
          trackId = added.trackId;
        }
        out = { ...out, tracks: out.tracks.map((t) => (t.id === trackId ? { ...t, name: a.sourceLabel, source: a.sourceKind } : t)) };
        out = insertItem(out, a, { preferTrack: trackId }).project;
      }
      return addToMediaList(out, media);
    });
    if (opts.select !== false) select(item.id);
    if (audios.length) notify(`Ses izleri ayrıldı: ${audios.map((a) => a.sourceLabel).join(', ')}`);
    // Yeşil ekran: anahtar rengi ilk kareden otomatik bulunur; siyah zeminde luma anahtara geçilir
    if (opts.category === 'chroma' && media.kind === 'video') {
      const fxId = item.effects?.[0]?.uid;
      detectKeyColor(item.media.url).then((res) => {
        if (!res) return;
        commit((p) => patchItem(p, item.id, (it) => (res.mode === 'luma'
          ? { blend: 'luma', effects: (it.effects || []).filter((e) => e.uid !== fxId) }
          : { effects: (it.effects || []).map((e) => (e.uid === fxId ? { ...e, params: { ...e.params, color: res.color } } : e)) })), { key: `autokey-${item.id}` });
      }).catch(() => {});
    }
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
      let info = await probe(path);
      // GIPHY'den gelen animasyonlu WebP: GIF gibi davranır (alfa korunur)
      if (info.kind === 'image' && /\.webp$/i.test(path) && (opts.category === 'gif' || opts.category === 'sticker')) {
        const dec = await decodeGif(fileUrl(path)).catch(() => null);
        if (dec && dec.frames.length > 1) info = { ...info, kind: 'gif', duration: dec.total };
      }
      return addMedia(info, opts);
    } catch (e) {
      notify(String(e.message || e));
    }
  };

  const addFile = (file, category) => addPath(file.path, { category, top: category === 'chroma' || category === 'gif' || category === 'sticker' });

  const addText = (preset, animated, opts = {}) => {
    const item = textItem(null, opts.time ?? timeRef.current, preset, animated);
    commit((p) => insertItem(p, item, { preferTrack: opts.trackId }).project);
    select(item.id);
    setTimeout(() => setRightTab('text'), 0);
  };

  const addShape = (kind, opts = {}) => {
    const item = shapeItem(null, opts.time ?? timeRef.current, kind);
    // Sticker ve efektler en üst izde, videonun üzerinde başlar
    const top = opts.top ?? (/^(emoji|badge):|^fx_/.test(kind));
    commit((p) => (top && !opts.trackId ? placeOnTop(p, item) : insertItem(p, item, { preferTrack: opts.trackId })).project);
    select(item.id);
  };

  const addAdjustment = ({ effect, filter, anim, preset } = {}, opts = {}) => {
    const item = adjustmentItem(null, opts.time ?? timeRef.current, preset?.duration || 3);
    if (preset) {
      item.effects = presetEffects(preset);
      item.name = preset.name;
      if (preset.filter) item.filter = { name: preset.filter, intensity: preset.filterIntensity ?? 1 };
      if (preset.fxFadeIn) item.fxFadeIn = preset.fxFadeIn;
      if (preset.fxFadeOut) item.fxFadeOut = preset.fxFadeOut;
    }
    if (effect) {
      item.effects = [{ uid: uid('fx'), type: effect, params: defaultParams(EFFECT_MAP[effect]), enabled: true }];
      item.name = EFFECT_MAP[effect]?.name || 'VFX';
    }
    if (filter) { item.filter = { name: filter, intensity: 1 }; item.name = 'Filtre'; }
    if (anim) { item.anim = { ...item.anim, [anim.slot]: { ...item.anim[anim.slot], type: anim.type } }; item.name = 'Animasyon'; }
    commit((p) => {
      let out = placeOnTop(p, item).project;
      // Hazır kombinasyonun yazı katmanı (ör. "● REC")
      if (preset?.text) {
        const tx = textItem(null, item.start, preset.text.preset || 'basic', false, item.duration);
        tx.text = { ...tx.text, content: preset.text.content, ...(preset.text.style || {}) };
        tx.name = preset.text.content;
        if (preset.text.transform) tx.transform = { ...tx.transform, ...preset.text.transform };
        out = placeOnTop(out, tx).project;
      }
      return out;
    });
    select(item.id);
    setTimeout(() => setRightTab(effect || preset ? 'effects' : filter ? 'filters' : anim ? 'animation' : 'effects'), 0);
  };

  // FAZ D3: VFX'i ayrı katman yerine doğrudan seçili öğeye uygula
  const applyVfxTo = (itemId, { effect, filter, anim, preset } = {}) => {
    commit((p) => patchItem(p, itemId, (it) => {
      if (effect) return { effects: [...(it.effects || []), { uid: uid('fx'), type: effect, params: defaultParams(EFFECT_MAP[effect]), enabled: true }] };
      if (preset) return { effects: [...(it.effects || []), ...presetEffects(preset)], ...(preset.filter ? { filter: { name: preset.filter, intensity: preset.filterIntensity ?? 1 } } : {}) };
      if (filter) return { filter: { name: filter, intensity: 1 } };
      if (anim) return { anim: { ...(it.anim || {}), [anim.slot]: { ...(it.anim?.[anim.slot] || { duration: 0.5, speed: 1 }), type: anim.type } } };
      return {};
    }));
    select(itemId);
    setTimeout(() => setRightTab(filter ? 'filters' : anim ? 'animation' : 'effects'), 0);
  };

  // FAZ D2: üzerine gelince geçici önizleme (projeye yazılmaz)
  const [vfxPreview, setVfxPreview] = useState(null); // { target: itemId|null, effect|filter|anim|preset }
  const displayProject = useMemo(() => {
    if (!vfxPreview) return project;
    const { target, ...what } = vfxPreview;
    if (target && project.items.some((i) => i.id === target)) {
      return patchItem(project, target, (it) => {
        if (what.effect) return { effects: [...(it.effects || []), { uid: 'preview-fx', type: what.effect, params: defaultParams(EFFECT_MAP[what.effect]), enabled: true }] };
        if (what.preset) return { effects: [...(it.effects || []), ...presetEffects(what.preset)], ...(what.preset.filter ? { filter: { name: what.preset.filter, intensity: 1 } } : {}) };
        if (what.filter) return { filter: { name: what.filter, intensity: 1 } };
        return {};
      });
    }
    const t = timeRef.current;
    const tmp = adjustmentItem(null, Math.max(0, t - 0.5), 1.5);
    tmp.id = 'preview-adj';
    if (what.effect) tmp.effects = [{ uid: 'preview-fx', type: what.effect, params: defaultParams(EFFECT_MAP[what.effect]), enabled: true }];
    if (what.preset) { tmp.effects = presetEffects(what.preset); if (what.preset.filter) tmp.filter = { name: what.preset.filter, intensity: 1 }; }
    if (what.filter) tmp.filter = { name: what.filter, intensity: 1 };
    return placeOnTop(project, tmp).project;
  }, [project, vfxPreview]);
  // Efektleri karşılaştırma: basılı tutarken seçili öğenin efektleri kapalı gösterilir
  const [compareOff, setCompareOff] = useState(null);
  const shownProject = useMemo(() => (compareOff
    ? patchItem(displayProject, compareOff, (it) => ({ effects: (it.effects || []).map((e) => ({ ...e, enabled: false })), filter: { name: 'normal', intensity: 1 } }))
    : displayProject), [displayProject, compareOff]);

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

  // edge: 'in' (kesim ya da klip başı) | 'out' (klip sonu)
  const applyTransition = (type, itemId, edge = 'in') => {
    const target = edge === 'out'
      ? (itemId ? projectRef.current.items.find((i) => i.id === itemId) : (selectedItem && isVisual(selectedItem) ? selectedItem : null))
      : transitionTarget(itemId);
    if (!target) { notify(edge === 'out' ? 'Klip sonu geçişi için önce bir klip seç.' : 'Geçiş için önce zaman çizelgesinde bir klip seç.'); return; }
    const key = edge === 'out' ? 'transitionOut' : 'transitionIn';
    const prev = target[key];
    commit((p) => patchItem(p, target.id, (it) => ({ [key]: { ...(it[key] || {}), type, duration: it[key]?.duration || p.transitionDuration || 0.6 } })));
    setSelection({ type: 'transition', itemId: target.id, edge });
    // FAZ E6: geçiş sesi (yalnızca yeni eklenen geçişte)
    if (projectRef.current.transitionSound && !prev?.type) {
      const d = projectRef.current.transitionDuration || 0.6;
      const at = edge === 'out' ? itemEnd(target) - d : target.start - d / 2;
      addSfx(projectRef.current.transitionSound === true ? 'whoosh' : projectRef.current.transitionSound, { time: Math.max(0, at), select: false });
    }
  };

  // FAZ E5: tüm kesimlere uygula (type 'random' ise her kesime rastgele)
  const applyTransitionAll = (type) => {
    const p0 = projectRef.current;
    const cuts = p0.items.filter((i) => isVisual(i) && i.type !== 'adjustment' && p0.items.some((x) => x.trackId === i.trackId && x.id !== i.id && x.type !== 'adjustment' && Math.abs(itemEnd(x) - i.start) < 0.02));
    if (!cuts.length) { notify('Birbirine bitişik klip yok (kesim bulunamadı).'); return; }
    const pool = TRANSITIONS.filter((t) => !['fadeWhite', 'morph'].includes(t.id)).map((t) => t.id);
    commit((p) => cuts.reduce((acc, it) => patchItem(acc, it.id, (x) => ({
      transitionIn: { ...(x.transitionIn || {}), type: type === 'random' ? pool[Math.floor(Math.random() * pool.length)] : type, duration: x.transitionIn?.duration || p.transitionDuration || 0.6 },
    })), p));
    notify(`${cuts.length} kesime geçiş eklendi`);
  };

  const addMusic = async (id, opts = {}) => {
    try {
      const bytes = await renderMusic(id);
      const info = await editorApi.importBytes(`axt_music_${id}.wav`, bytes);
      const itemId = addMedia({ ...info, name: MUSIC[id]?.name || info.name }, { ...opts, category: 'music' });
      // vuruşlar hazır: mıknatıs ve "vuruşlara göre kes" hemen çalışır
      if (itemId) commit((p) => patchItem(p, itemId, { beats: musicBeats(id), bpm: MUSIC[id]?.bpm }));
    } catch (e) {
      notify(String(e.message || e));
    }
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

  // FAZ G: kayıt paneli — mikrofon (çoklu çekim), kamera (resim içinde resim), ekran
  const addRecording = async (bytes, startAt, opts = {}) => {
    const kind = opts.kind || 'audio';
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const name = `${kind === 'camera' ? 'kamera' : kind === 'screen' ? 'ekran' : 'ses'}_kaydi_${stamp}.webm`;
      const info0 = await editorApi.importBytes(name, bytes);
      // MediaRecorder WebM'de süre bilgisi çoğu zaman yok: ölçülen süreyi kullan
      const info = { ...info0, duration: info0.duration > 0 ? info0.duration : opts.duration || 1, kind: kind === 'audio' ? 'audio' : (info0.kind || 'video') };
      const label = opts.name || (kind === 'camera' ? 'Kamera' : kind === 'screen' ? 'Ekran kaydı' : 'Ses kaydı');
      const item = mediaItem({ ...info, name: label }, null, startAt);
      item.name = label;
      if (kind === 'audio') {
        if (opts.takeGroup) { item.takeGroup = opts.takeGroup; item.take = opts.take || 1; item.name = `${label} · Çekim ${opts.take || 1}`; }
        if (opts.audioFx) item.audioFx = { ...(item.audioFx || {}), ...opts.audioFx };
      }
      if (kind === 'camera') {
        // varsayılan: sağ alt köşe, yuvarlak maske
        item.transform = { ...item.transform, scale: opts.scale ?? 0.3, x: opts.x ?? 0.84, y: opts.y ?? 0.76, fit: 'contain' };
        if (opts.circle !== false) {
          item.transform.fit = 'cover';
          item.maskShape = { type: 'ellipse', x: 0.21875, y: 0, w: 0.5625, h: 1, feather: 0.02 };
        }
      }
      commit((p) => {
        let out = p;
        if (kind === 'audio') {
          // aynı çekim grubundaki önceki çekimler sessize alınır (en son çekim duyulur)
          if (opts.takeGroup) out = { ...out, items: out.items.map((i) => (i.takeGroup === opts.takeGroup ? { ...i, muted: true } : i)) };
          const r = addTrack(out, 'audio');
          out = { ...r.project, tracks: r.project.tracks.map((t) => (t.id === r.trackId ? { ...t, name: kind === 'audio' ? 'Seslendirme' : t.name, source: 'mic' } : t)) };
          out = { ...out, items: [...out.items, { ...item, trackId: r.trackId }] };
        } else {
          out = placeOnTop(out, item).project;
        }
        return addToMediaList(out, info);
      });
      select(item.id);
      notify(kind === 'camera' ? 'Kamera kaydı eklendi' : kind === 'screen' ? 'Ekran kaydı eklendi' : `Ses kaydı eklendi${opts.take > 1 ? ` (çekim ${opts.take})` : ''}`);
      return item.id;
    } catch (e) {
      notify(String(e.message || e));
      return null;
    }
  };

  // Çekimlerden birini seç: grubun diğerleri sessize alınır
  const pickTake = (itemId) => commit((p) => {
    const it = p.items.find((i) => i.id === itemId);
    if (!it?.takeGroup) return p;
    return { ...p, items: p.items.map((i) => (i.takeGroup === it.takeGroup ? { ...i, muted: i.id !== itemId } : i)) };
  });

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

  // source: 'all' ya da bir ses izinin kimliği (ör. yalnızca mikrofon — Discord konuşmaları karışmasın)
  // FAZ H3: altyazı listesi düzenleme
  const timeSubtitle = (id, start, end) => commit((p) => patchItem(p, id, () => ({ start: Math.max(0, start), duration: Math.max(0.2, end - start) })), { key: `subt-${id}` });
  const splitSubtitle = (id) => commit((p) => {
    const it = p.items.find((i) => i.id === id);
    if (!it) return p;
    const words = it.text.content.split(/\s+/).filter(Boolean);
    if (words.length < 2) return p;
    const half = Math.ceil(words.length / 2);
    const a = words.slice(0, half).join(' ');
    const b = words.slice(half).join(' ');
    const d1 = Math.max(0.2, it.duration * (a.length / Math.max(1, a.length + b.length)));
    const right = { ...structuredClone(it), id: uid(), start: it.start + d1, duration: Math.max(0.2, it.duration - d1), text: { ...it.text, content: b }, name: b.slice(0, 40) };
    const out = patchItem(p, id, { duration: d1, text: { ...it.text, content: a }, name: a.slice(0, 40) });
    return { ...out, items: [...out.items, right] };
  });
  const mergeSubtitle = (id) => commit((p) => {
    const list = p.items.filter((i) => i.subtitle).sort((a, b) => a.start - b.start);
    const k = list.findIndex((i) => i.id === id);
    const it = list[k];
    const next = list[k + 1];
    if (!it || !next) return p;
    const content = `${it.text.content} ${next.text.content}`.replace(/\s+/g, ' ').trim();
    const out = patchItem(p, id, { duration: itemEnd(next) - it.start, text: { ...it.text, content }, name: content.slice(0, 40) });
    return { ...out, items: out.items.filter((i) => i.id !== next.id) };
  });
  const replaceInSubtitles = (find, repl) => {
    if (!find) return;
    const esc = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(esc, 'gi');
    const n = projectRef.current.items.filter((i) => i.subtitle && i.text.content.toLocaleLowerCase('tr').includes(find.toLocaleLowerCase('tr'))).length;
    commit((p) => ({ ...p, items: p.items.map((i) => {
      if (!i.subtitle || !re.test(i.text.content)) return i;
      re.lastIndex = 0;
      const content = i.text.content.replace(re, repl);
      return { ...i, text: { ...i.text, content }, name: content.slice(0, 40) };
    }) }));
    notify(`${n} altyazıda değiştirildi`);
  };
  // FAZ H4: tüm altyazıların konumu (alt / orta / üst)
  const positionSubtitles = (y) => commit((p) => ({ ...p, items: p.items.map((i) => (i.subtitle ? { ...i, transform: { ...(i.transform || {}), y } } : i)) }));

  const autoSubtitles = async (language, source = 'all', opts = {}) => {
    const p = projectRef.current;
    const only = source && source !== 'all'
      ? { ...p, tracks: p.tracks.map((t) => ({ ...t, solo: false, muted: t.id === source ? false : t.muted })), items: p.items.filter((i) => i.trackId === source) }
      : p;
    const audio = audioEntries(only);
    if (!audio.length) throw new Error('Zaman çizelgesinde ses yok.');
    const segs = await editorApi.transcribe({ audio, duration: projectDuration(p), language, model: opts.model || '', translate: !!opts.translate, maxLen: opts.maxLen || 0 });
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
    if (selection.type === 'gap') {
      commit((p) => closeGap(p, selection));
      setSelection({ type: 'none' });
      return;
    }
    if (selection.type === 'transition') {
      commit((p) => patchItem(p, selection.itemId, { [selection.edge === 'out' ? 'transitionOut' : 'transitionIn']: null }));
      setSelection({ type: 'none' });
      return;
    }
    if (!selectedIds.length) return;
    commit((p) => removeEmptyTracks(removeItems(p, cohortIds(p, selectedIds))));
    setSelection({ type: 'none' });
  };
  const targetsAtPlayhead = () => (selectedIds.length ? cohortIds(projectRef.current, selectedIds) : projectRef.current.items.filter((i) => timeRef.current > i.start && timeRef.current < itemEnd(i)).map((i) => i.id));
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
      case 'music': addMusic(payload.id, opts); break;
      case 'text': addText(payload.preset, payload.animated, opts); break;
      case 'shape': addShape(payload.shape, opts); break;
      case 'vfx': addAdjustment({}, opts); break;
      case 'preset':
        if (at.itemId) applyVfxTo(at.itemId, { preset: payload.preset });
        else addAdjustment({ preset: payload.preset }, opts);
        break;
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
    const ids = cohortIds(p, selectedIds);
    const items = p.items.filter((i) => ids.includes(i.id));
    if (!items.length) return;
    clipboardRef.current = items.map((i) => structuredClone(i));
    if (cut) {
      commit((pr) => removeEmptyTracks(removeItems(pr, ids)));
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
      const k = e.key.toLowerCase();
      const plain = !ctrl && !e.altKey && !e.shiftKey;
      const tl = TOOLS.find((x) => x.key === k);
      if (e.code === 'Space') { e.preventDefault(); playerRef.current?.toggle(); }
      else if (plain && tl) { setTool(tl.id); }
      else if (plain && (k === 'j' || k === 'l')) shuttleTo(k === 'l' ? 1 : -1);
      else if (plain && k === 'k') { playerRef.current?.pause(); }
      else if (plain && k === 'i') setInOut((r) => ({ a: timeRef.current, b: r?.b != null && r.b > timeRef.current ? r.b : null }));
      else if (plain && k === 'o') setInOut((r) => ({ a: r?.a != null && r.a < timeRef.current ? r.a : 0, b: timeRef.current }));
      else if ((ctrl && e.shiftKey && k === 'x') || (e.altKey && k === 'x')) { e.preventDefault(); setInOut(null); }
      else if (e.shiftKey && !ctrl && k === 'i') { if (inOut?.a != null) seek(inOut.a); }
      else if (e.shiftKey && !ctrl && k === 'o') { if (inOut?.b != null) seek(inOut.b); }
      else if (e.key === ';' || e.key === "'") { e.preventDefault(); doLiftExtract(e.key === "'"); }
      else if (e.shiftKey && !ctrl && k === 'e') { if (selectedIds.length) commit((p) => toggleEnabled(p, selectedIds)); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const t = editPoint(projectRef.current, timeRef.current, e.key === 'ArrowDown' ? 1 : -1); if (t != null) seek(t); }
      else if (e.key === '\\') fitZoom();
      else if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); if (selectedIds.length) duplicate(selectedIds); }
      else if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(false); }
      else if (ctrl && e.key.toLowerCase() === 'x') { e.preventDefault(); copySelection(true); }
      else if (ctrl && e.shiftKey && e.key.toLowerCase() === 'v') { e.preventDefault(); doPasteStyle(); }
      else if (ctrl && e.key.toLowerCase() === 'v') { e.preventDefault(); paste(); }
      else if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); doSplit(); }
      else if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelection({ type: 'items', ids: projectRef.current.items.map((i) => i.id) }); }
      else if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) { e.preventDefault(); setHelpOpen((v) => !v); }
      else if (e.key.toLowerCase() === 'm' && e.shiftKey && !ctrl) doAddMarker();
      else if (e.key === ',' || e.key === '.') { const t = jumpTarget(projectRef.current, timeRef.current, e.key === '.' ? 1 : -1); if (t != null) seek(t); }
      else if (e.key.toLowerCase() === 'g' && !ctrl && !e.shiftKey) doCloseGaps();
      else if (e.key.toLowerCase() === 'm' && !ctrl && selectedIds.length) { commit((p) => selectedIds.reduce((acc, id) => patchItem(acc, id, (it) => ({ muted: !it.muted })), p)); }
      else if (ctrl && e.shiftKey && k === 'g') { e.preventDefault(); if (selectedIds.length) commit((p) => ungroupItems(p, selectedIds)); }
      else if (ctrl && k === 'g') { e.preventDefault(); if (selectedIds.length >= 2) { commit((p) => groupItems(p, selectedIds)); notify('Gruplandı'); } }
      else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); editorApi.saveProject(projectRef.current).then(() => notify('Proje kaydedildi')).catch((x) => notify(String(x))); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && e.shiftKey) { e.preventDefault(); doRipple(); }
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

  useEffect(() => { if (!playing) setShuttle(1); }, [playing]);
  // JKL mekiği: aynı yöne tekrar basınca hız ikiye katlanır (1x, 2x, 4x, 8x)
  const shuttleTo = (dir) => {
    const pl = playerRef.current;
    if (!pl) return;
    const cur = pl.playing ? pl.rate || 1 : 0;
    const r = Math.sign(cur) === dir ? Math.min(8, Math.abs(cur) * 2) * dir : dir;
    pl.setRate(r);
    if (!pl.playing) pl.play();
    setShuttle(r);
  };
  // Kaldır (;) ve Çıkar ('): giriş-çıkış aralığını hedef izlerden siler
  const doLiftExtract = (extract) => {
    const p0 = projectRef.current;
    if (inOut?.a == null) { notify('Önce giriş (I) ve çıkış (O) noktası belirle.'); return; }
    const a = inOut.a;
    const b = inOut.b ?? projectDuration(p0);
    const targets = p0.tracks.filter((t) => t.target !== false).map((t) => t.id);
    if (!targets.length) { notify('Hedef iz yok: iz başlığındaki V1/A1 düğmesiyle hedef seç.'); return; }
    commit((p) => (extract ? extractRange(p, a, b, targets) : liftRange(p, a, b, targets)));
    setSelection({ type: 'none' });
    if (extract) { setInOut(null); seek(a); }
    notify(extract ? 'Aralık çıkarıldı (boşluk kapandı)' : 'Aralık kaldırıldı (boşluk bırakıldı)');
  };

  const doRipple = () => {
    if (!selectedIds.length) return;
    commit((p) => rippleDelete(p, selectedIds));
    setSelection({ type: 'none' });
  };
  const doCloseGaps = () => {
    const tracks = selectedIds.length ? [...new Set(projectRef.current.items.filter((i) => selectedIds.includes(i.id)).map((i) => i.trackId))] : null;
    commit((p) => closeGaps(p, tracks));
    notify(tracks ? 'Seçili izlerdeki boşluklar kapatıldı' : 'Tüm izlerdeki boşluklar kapatıldı');
  };
  const [reversing, setReversing] = useState(null);
  const toggleReverse = async (id) => {
    const it = projectRef.current.items.find((i) => i.id === id);
    if (!it?.media) return;
    if (it.reversed) { commit((p) => undoReverse(p, id)); return; }
    const { start, end } = reverseSegment(it);
    setReversing(id);
    try {
      const path = await editorApi.reverse(it.media.path, start, end);
      commit((p) => applyReverse(p, id, path, fileUrl(path)));
      notify('Ters oynatma uygulandı');
    } catch (e) {
      notify(String(e.message || e));
    } finally { setReversing(null); }
  };
  const doAddMarker = () => commit((p) => addMarker(p, timeRef.current));
  const copyStyle = () => {
    const src = selectedItem && selectedItem.type !== 'audio' ? selectedItem : null;
    if (!src) return;
    styleRef.current = structuredClone({ id: src.id, color: src.color, filter: src.filter, effects: src.effects, anim: src.anim });
    notify('Efektler kopyalandı — Ctrl+Shift+V ile yapıştır');
  };
  const doPasteStyle = () => {
    if (!styleRef.current) { copyStyle(); return; }
    if (!selectedIds.length) return;
    commit((p) => pasteStyle(p, styleRef.current, selectedIds));
    notify('Efektler yapıştırıldı');
  };

  const fitZoom = () => {
    const d = projectDuration(project);
    const w = (document.body.clientWidth || 1200) - 260;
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
      const p = upgradeProject(await editorApi.loadProject(id));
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
    updateLibrary: (patch) => saveLib({ ...library, ...patch }), addPath, addMusic,
    fitAudioToVideo: (id) => commit((p) => fitAudioToVideo(p, id)),
    selectedItem, applyVfxTo, setVfxPreview, setCompareOff, saveVfxPreset: (preset) => saveLib({ ...library, vfxPresets: [preset, ...(library.vfxPresets || [])] }),
    deleteVfxPreset: (id) => saveLib({ ...library, vfxPresets: (library.vfxPresets || []).filter((x) => x.id !== id) }),
    project, clips, imported, library, folderFiles, scanFolder, addFolder, removeFolder, importFiles,
    addMedia, addClip, addFile, addText, addShape, addAdjustment, applyTransition, applyTransitionAll, setProjectProp: (patch) => commit((p) => ({ ...p, ...patch })), addSfx, addRecording, pickTake, removeItem: (id) => commit((p) => removeEmptyTracks(removeItems(p, [id]))),
    addSubtitles, removeSubtitles, updateSubtitle, styleSubtitles, autoSubtitles, timeSubtitle, splitSubtitle, mergeSubtitle, replaceInSubtitles, positionSubtitles, notify, setLeft: setLeftTab,
    player: playerRef.current, time, seek, select, insertFreeze: doFreeze, detachAudio: (id) => commit((p) => detachAudio(p, id)),
    unlink: (ids) => commit((p) => unlinkItems(p, ids)), relink: (ids) => commit((p) => relinkItems(p, ids)),
    setSplitAudio: (v) => commit((p) => ({ ...p, splitAudio: v })),
    duplicate, masterVolume, setMasterVolume, thumbKey,
    templates: BUILTIN_TEMPLATES, userTemplates, applyTemplate, saveTemplate, deleteTemplate, selectedCount: selectedIds.length,
    layout, copySelection, paste, canPaste: clipboardRef.current.length > 0,
    copyStyle, pasteStyle: doPasteStyle, canPasteStyle: !!styleRef.current, rippleDelete: doRipple, closeGaps: doCloseGaps, addMarker: doAddMarker, toggleReverse, reversing,
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#0e0e10] text-white select-none" style={{ fontFamily: '"Segoe UI Variable", "Segoe UI", sans-serif' }}>
      {/* Üst çubuk */}
      <header className="h-12 shrink-0 flex items-center gap-3 px-3 border-b border-white/5 relative">
        <div className="relative">
          <button onClick={openMenu} className="flex items-center gap-1 h-8 px-2 rounded-md hover:bg-white/10">
            <img src={logo} alt="AxT" draggable={false} className="w-6 h-6 rounded-md" />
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
          {project.items.length > 0 && (
            <span className={`ml-2 text-[11px] whitespace-nowrap ${saveState.error ? 'text-red-300' : 'text-white/40'}`} title="Proje her değişiklikte otomatik kaydedilir">
              {saveState.error ? 'Kaydedilemedi' : saveState.dirty ? 'Kaydediliyor…' : saveState.at ? `Kaydedildi · ${saveState.at.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}
            </span>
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
          project={shownProject}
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

      {/* Önizleme / zaman çizelgesi ayırıcısı: sürükleyerek zaman çizelgesini büyüt */}
      <div onPointerDown={startTlResize} title="Zaman çizelgesi yüksekliği — sürükle" className="h-2 shrink-0 cursor-row-resize group flex items-center justify-center">
        <div className="w-10 h-1 rounded-full bg-white/10 group-hover:bg-[#c6f432]/70" />
      </div>
      {/* Araç çubuğu */}
      <div className="h-12 shrink-0 flex items-center gap-1 px-3 border-y border-white/5 bg-[#121214] overflow-x-auto">
        <IconButton icon={Scissors} title="Böl (S)" onClick={doSplit} />
        <IconButton icon={Trash2} title="Sil (Del)" onClick={doDelete} disabled={!selectedIds.length && selection.type !== 'transition'} />
        <IconButton icon={ChevronFirst} title="Başı oynatma kafasına kırp (Q)" onClick={doTrimStart} />
        <IconButton icon={ChevronLast} title="Sonu oynatma kafasına kırp (W)" onClick={doTrimEnd} />
        <IconButton icon={Copy} title="Çoğalt (Ctrl+D)" onClick={() => selectedIds.length && duplicate(selectedIds)} disabled={!selectedIds.length} />
        <IconButton icon={Snowflake} title="1 sn kare dondur" onClick={() => selectedItem?.type === 'video' && doFreeze(selectedItem.id, 1)} disabled={selectedItem?.type !== 'video'} />
        <IconButton icon={ListX} title="Dalgalı sil: sil ve boşluğu kapat (Shift+Del)" onClick={doRipple} disabled={!selectedIds.length} />
        <IconButton icon={AlignHorizontalJustifyStart} title="Boşlukları kapat (G)" onClick={doCloseGaps} disabled={!project.items.length} />
        <IconButton icon={Bookmark} title="İşaretçi ekle (Shift+M)" onClick={doAddMarker} />
        <div className="w-px h-5 bg-white/10 mx-1" />
        <IconButton icon={AudioWaveform} title="Ses dalgalarını göster" active={showWave} onClick={() => setShowWave((v) => !v)} />
        <IconButton icon={Magnet} title="Mıknatıs (yapıştırma) — Alt ile sürüklerken geçici kapanır" active={snapping} onClick={() => setSnapping((v) => !v)} />
        <IconButton icon={Link2} title="Bağlı seçim: grup, video ve ses birlikte taşınır (kapalıyken tek tek)" active={linkSel} onClick={() => setLinkSel((v) => !v)} />
        <div className="w-px h-5 bg-white/10 mx-1" />
        <IconButton icon={LogIn} title="Giriş noktası (I)" active={inOut?.a != null} onClick={() => setInOut((r) => ({ a: timeRef.current, b: r?.b != null && r.b > timeRef.current ? r.b : null }))} />
        <IconButton icon={LogOut} title="Çıkış noktası (O)" active={inOut?.b != null} onClick={() => setInOut((r) => ({ a: r?.a != null && r.a < timeRef.current ? r.a : 0, b: timeRef.current }))} />
        <IconButton icon={ArrowUpFromLine} title="Kaldır (;): giriş-çıkış aralığını hedef izlerden sil, boşluk kalsın — Çıkar ('): boşluğu da kapat" onClick={() => doLiftExtract(false)} disabled={inOut?.a == null} />
        {inOut && <button onClick={() => setInOut(null)} title="Giriş/çıkışı temizle (Ctrl+Shift+X)" className="h-6 px-1.5 rounded bg-[#c6f432]/15 text-[10px] font-mono text-[#c6f432] hover:bg-[#c6f432]/25">{fmtTime(inOut.a ?? 0)}–{inOut.b != null ? fmtTime(inOut.b) : 'son'} ✕</button>}
        <div className="flex-1 flex items-center justify-center gap-2">
          <IconButton icon={Square} title="Durdur ve başa dön" onClick={() => { playerRef.current?.pause(); seek(0); }} />
          <IconButton icon={Rewind} title="Geri oynat (J — tekrar bas: 2x, 4x, 8x)" active={playing && shuttle < 0} onClick={() => shuttleTo(-1)} />
          <button onClick={() => playerRef.current?.toggle()} className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition">
            {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <IconButton icon={FastForward} title="İleri sar (L — tekrar bas: 2x, 4x, 8x · K: dur)" active={playing && shuttle > 1} onClick={() => shuttleTo(1)} />
          <div className="text-[12px] font-mono text-white/80 whitespace-nowrap text-center px-1" title="saat:dakika:saniye:kare">{timecode(time, project.fps || 60)} <span className="text-white/35">/ {timecode(duration, project.fps || 60)}</span></div>
          {playing && shuttle !== 1 && <span className="text-[11px] font-bold text-[#c6f432] w-8">{shuttle > 0 ? '' : '◀'}{Math.abs(shuttle)}x</span>}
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
      <div className="min-h-[160px] shrink-0 flex flex-col" style={{ height: tlH }}>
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
          tool={tool}
          setTool={setTool}
          inOut={inOut}
          linkSel={linkSel}
          fps={project.fps || 60}
          clipActions={{
            cut: () => copySelection(true), copy: () => copySelection(false), paste, split: doSplit,
            ripple: doRipple, remove: doDelete, duplicate: (ids) => duplicate(ids),
          }}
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
          selectionLabel={inOut?.a != null ? 'Giriş → Çıkış' : 'Seçili öğeler'}
          selectionRange={inOut?.a != null ? { start: inOut.a, end: inOut.b ?? projectDuration(project) } : selectedIds.length ? { start: Math.min(...project.items.filter((i) => selectedIds.includes(i.id)).map((i) => i.start)), end: Math.max(...project.items.filter((i) => selectedIds.includes(i.id)).map((i) => itemEnd(i))) } : null}
          onClose={() => setRenderOpen(false)}
          onDone={(clip) => onExported?.(clip)}
        />
      )}
    </div>
  );
}
