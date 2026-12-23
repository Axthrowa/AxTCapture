import React, { useEffect, useRef, useState } from 'react';
import { Share2, Copy, Link2, Check, RefreshCw, Send, ClipboardCopy, Minimize2 } from 'lucide-react';
import { call } from '../lib/desktop';

const PRIVACY = [['public', 'Herkese açık'], ['unlisted', 'Liste dışı'], ['private', 'Özel']];
// Discord'un ücretsiz ve Nitro Basic sınırları
const FIT_SIZES = [10, 50];
const EXPIRY = [[14, '14 gün'], [7, '7 gün'], [30, '30 gün'], [0, 'Kalıcı']];

function expiryText(clip) {
  const until = clip.shareLinkExpires || clip.shareDeleteAt;
  if (!until) return 'Kalıcı';
  const at = Date.parse(until);
  if (!at) return '';
  const days = Math.ceil((at - Date.now()) / 86400000);
  return days <= 0 ? 'Süresi doldu' : `${days} gün geçerli`;
}

/** Görüntüleyicideki "Paylaş" menüsü: panoya kopyala, boyuta sığdır, bağlantı oluştur, Discord'a gönder. */
export default function ShareMenu({ clip, onChanged, onNotify }) {
  const [open, setOpen] = useState(false);
  const [privacy, setPrivacy] = useState('unlisted');
  const [expiry, setExpiry] = useState(14);
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (box.current && !box.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const run = async (label, fn) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      onNotify?.(String(e));
    }
    setBusy('');
  };

  const merge = (raw) => onChanged({
    ...clip,
    shareUrl: raw.shareUrl,
    shareKey: raw.shareKey,
    shareDeleteAt: raw.shareDeleteAt,
    shareLinkExpires: raw.shareLinkExpires,
    sharePrivacy: raw.sharePrivacy,
    uploaded: raw.uploaded,
  });

  const copyLink = async () => {
    await navigator.clipboard.writeText(clip.shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
        box.current.querySelector('button').focus();
      }}
    >
      <button aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-lime-400 hover:bg-lime-300 text-[12px] font-bold text-black">
        <Share2 className="w-3.5 h-3.5" /> Paylaş
      </button>
      {open && (
        <div className="absolute bottom-10 left-0 z-20 w-80 rounded-xl bg-[#1c1c1f] ring-1 ring-white/10 shadow-2xl p-3 space-y-3 text-[12px] text-white">
          <button
            onClick={() => run('copy', async () => {
              await call('copy_clip_file', { path: clip.path });
              onNotify?.('Dosya panoya kopyalandı — Discord’a yapıştırabilirsin');
            })}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/10"
          >
            <ClipboardCopy className="w-4 h-4 text-lime-400" /> {busy === 'copy' ? 'Kopyalanıyor…' : 'Dosyayı panoya kopyala'}
          </button>
          <div className="flex items-center gap-2 px-2.5 py-1">
            <Minimize2 className="w-4 h-4 text-lime-400" />
            <span className="flex-1">{busy === 'fit' ? 'Küçültülüyor…' : 'Boyuta sığdır ve kopyala'}</span>
            {FIT_SIZES.map((megabytes) => (
              <button
                key={megabytes}
                disabled={busy === 'fit'}
                title={`${megabytes} MB’ın altında bir kopya hazırlar; klibin kendisi değişmez`}
                onClick={() => run('fit', async () => {
                  await call('fit_clip', { id: clip.id, megabytes });
                  onNotify?.(`${megabytes} MB’ın altındaki kopya panoda — Discord’a yapıştırabilirsin`);
                })}
                className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-35 font-semibold"
              >
                {megabytes} MB
              </button>
            ))}
          </div>
          <button
            onClick={() => run('discord', async () => {
              await call('send_to_discord', { id: clip.id });
              onNotify?.('Discord’a gönderildi');
            })}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/10"
          >
            <Send className="w-4 h-4 text-brand-300" /> {busy === 'discord' ? 'Gönderiliyor…' : 'Discord’a gönder (webhook)'}
          </button>
          <div className="border-t border-white/10 pt-3 space-y-2">
            <p className="text-[11px] font-bold tracking-wide text-white/50">PAYLAŞIM BAĞLANTISI</p>
            {clip.shareUrl ? (
              <>
                <div className="flex items-center gap-1.5">
                  <input aria-label="Paylaşım bağlantısı" readOnly value={clip.shareUrl} className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-black/40 text-[11px] text-white/80 outline-none" onFocus={(e) => e.target.select()} />
                  <button autoFocus aria-label="Bağlantıyı kopyala" onClick={copyLink} className="h-8 px-2 rounded-lg bg-white/10 hover:bg-white/15">{copied ? <Check className="w-3.5 h-3.5 text-lime-400" /> : <Copy className="w-3.5 h-3.5" />}</button>
                </div>
                <p className="text-[11px] text-white/50">
                  {(PRIVACY.find(([v]) => v === clip.sharePrivacy) || [null, ''])[1]} · {expiryText(clip)}
                </p>
                {clip.shareKey && clip.shareLinkExpires && (
                  <button
                    onClick={() => run('refresh', async () => merge(await call('refresh_share_link', { id: clip.id })))}
                    className="flex items-center gap-1.5 text-[11px] text-white/60 hover:text-white"
                  >
                    <RefreshCw className="w-3 h-3" /> {busy === 'refresh' ? 'Yenileniyor…' : 'Bağlantıyı yenile (7 gün)'}
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="flex gap-2">
                  <select aria-label="Kimler görebilir" value={privacy} onChange={(e) => setPrivacy(e.target.value)} className="flex-1 h-8 rounded-lg bg-black/40 px-2 outline-none">
                    {PRIVACY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <select aria-label="Bağlantı süresi" value={expiry} onChange={(e) => setExpiry(Number(e.target.value))} className="h-8 rounded-lg bg-black/40 px-2 outline-none">
                    {EXPIRY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <button
                  onClick={() => run('link', async () => {
                    const raw = await call('share_clip', { id: clip.id, privacy, expiryDays: expiry });
                    merge(raw);
                    await navigator.clipboard.writeText(raw.shareUrl).catch(() => {});
                    onNotify?.('Bağlantı oluşturuldu ve panoya kopyalandı');
                  })}
                  className="w-full flex items-center justify-center gap-2 h-8 rounded-lg bg-white/10 hover:bg-white/15 font-semibold"
                >
                  <Link2 className="w-3.5 h-3.5" /> {busy === 'link' ? 'Yükleniyor…' : 'Bağlantı oluştur'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
