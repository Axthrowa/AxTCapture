import { useCallback, useRef, useState } from 'react';

// Geri al / yinele destekli proje durumu.
// commit(fn, { key }) — aynı key ile art arda gelen değişiklikler tek adım sayılır.
export function useProjectStore(initial) {
  const [state, setState] = useState(() => ({ project: initial, past: [], future: [] }));
  const meta = useRef({ key: null, at: 0 });

  const commit = useCallback((fn, opts = {}) => {
    setState((s) => {
      const next = typeof fn === 'function' ? fn(s.project) : fn;
      if (!next || next === s.project) return s;
      const now = Date.now();
      const coalesce = opts.key && meta.current.key === opts.key && now - meta.current.at < 1500;
      meta.current = { key: opts.key || null, at: now };
      const past = opts.history === false || coalesce ? s.past : [...s.past.slice(-150), s.project];
      return { project: { ...next, updatedAt: new Date().toISOString() }, past, future: opts.history === false ? s.future : [] };
    });
  }, []);

  const undo = useCallback(() => {
    meta.current = { key: null, at: 0 };
    setState((s) => {
      if (!s.past.length) return s;
      const prev = s.past[s.past.length - 1];
      return { project: prev, past: s.past.slice(0, -1), future: [s.project, ...s.future] };
    });
  }, []);

  const redo = useCallback(() => {
    meta.current = { key: null, at: 0 };
    setState((s) => {
      if (!s.future.length) return s;
      const [next, ...rest] = s.future;
      return { project: next, past: [...s.past, s.project], future: rest };
    });
  }, []);

  const reset = useCallback((project) => {
    meta.current = { key: null, at: 0 };
    setState({ project, past: [], future: [] });
  }, []);

  return {
    project: state.project,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    commit,
    undo,
    redo,
    reset,
  };
}
