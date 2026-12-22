import { useEffect } from 'react';
import { hold } from './idle';

// `on` doğruyken (kaydedilmemiş girdi, açık editör…) gizli pencere kapatılmaz.
export function useHold(on = true) {
  useEffect(() => (on ? hold() : undefined), [on]);
}
