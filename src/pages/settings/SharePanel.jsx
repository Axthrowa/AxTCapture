import React, { useEffect, useState } from 'react';
import { KeyRound, Check } from 'lucide-react';
import { call } from '../../lib/desktop';
import { Row } from './RecorderExtras';

export const PRIVACY = [['public', 'Herkese açık'], ['unlisted', 'Liste dışı (bağlantıyı bilen)'], ['private', 'Özel (süreli imzalı bağlantı)']];
export const EXPIRY = [[14, '14 gün'], [7, '7 gün'], [30, '30 gün'], [0, 'Kalıcı']];

function Input({ value, onChange, placeholder, width = 'w-72', type = 'text' }) {
  return (
    <input
      type={type}
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`${width} rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white`}
    />
  );
}

function Choice({ value, onChange, options }) {
  return (
    <select value={String(value)} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
      {options.map(([v, label]) => <option key={String(v)} value={String(v)}>{label}</option>)}
    </select>
  );
}

/** Gizli anahtar: arayüzde tutulmaz, Windows Kimlik Bilgisi Yöneticisi'ne yazılır. */
function SecretField({ name, saved, onSaved, placeholder }) {
  const [value, setValue] = useState('');
  const [state, setState] = useState('');
  return (
    <div className="flex items-center gap-2">
      <Input type="password" value={value} onChange={setValue} placeholder={saved ? '•••••••• (kayıtlı)' : placeholder} width="w-56" />
      <button
        onClick={async () => {
          try {
            await call('store_share_secret', { name, value });
            setValue('');
            setState(value ? 'Kaydedildi' : 'Silindi');
            onSaved();
          } catch (e) {
            setState(String(e));
          }
        }}
        className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
      >
        <KeyRound className="w-3.5 h-3.5" /> {value ? 'Kaydet' : saved ? 'Sil' : 'Kaydet'}
      </button>
      {state && <span className="text-[11px] text-slate-400 flex items-center gap-1"><Check className="w-3 h-3" />{state}</span>}
    </div>
  );
}

/** Kendi "kayıtlı mı?" durumunu yükleyen gizli anahtar alanı (SharePanel dışındaki ayar sayfaları için). */
export function StoredSecret({ name, statusKey, placeholder }) {
  const [saved, setSaved] = useState(false);
  const load = () => call('share_secret_status').then((s) => setSaved(!!s[statusKey])).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  return <SecretField name={name} saved={saved} onSaved={load} placeholder={placeholder} />;
}

export default function SharePanel({ opt, setOpt }) {
  const [secrets, setSecrets] = useState({ s3: false, http: false, discord: false });
  const load = () => call('share_secret_status').then(setSecrets).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const target = opt.shareTarget || '';
  return (
    <>
      <Row title="Paylaşım hedefi" text="“Bağlantı oluştur” klibi kendi depolamana yükler. S3 uyumlu: AWS S3, Cloudflare R2, Backblaze B2, MinIO. Kendi sunucun: dosya multipart “file” alanıyla POST edilir, yanıttaki “url” kullanılır.">
        <Choice value={target} onChange={(shareTarget) => setOpt({ shareTarget })} options={[['', 'Kapalı'], ['s3', 'S3 uyumlu depolama'], ['http', 'Kendi sunucum (HTTP)']]} />
      </Row>
      {target === 's3' && (
        <>
          <Row title="Uç nokta" text="Ör. https://<hesap>.r2.cloudflarestorage.com ya da https://s3.eu-central-1.amazonaws.com (yol tarzı adresleme).">
            <Input value={opt.s3Endpoint} onChange={(s3Endpoint) => setOpt({ s3Endpoint })} placeholder="https://…" />
          </Row>
          <Row title="Bölge ve kova">
            <div className="flex gap-2">
              <Input value={opt.s3Region} onChange={(s3Region) => setOpt({ s3Region })} placeholder="auto / us-east-1" width="w-32" />
              <Input value={opt.s3Bucket} onChange={(s3Bucket) => setOpt({ s3Bucket })} placeholder="kova-adi" width="w-40" />
            </div>
          </Row>
          <Row title="Erişim anahtarı">
            <Input value={opt.s3AccessKey} onChange={(s3AccessKey) => setOpt({ s3AccessKey })} placeholder="Access key ID" />
          </Row>
          <Row title="Gizli anahtar" text="Ayar dosyasına yazılmaz; Windows Kimlik Bilgisi Yöneticisi'nde saklanır.">
            <SecretField name="s3-secret" saved={secrets.s3} onSaved={load} placeholder="Secret access key" />
          </Row>
          <Row title="Herkese açık adres (isteğe bağlı)" text="Kovanın genel adresi (ör. R2 özel alan adı). Boşsa her bağlantı en fazla 7 gün geçerli imzalı bağlantı olur.">
            <Input value={opt.s3PublicBase} onChange={(s3PublicBase) => setOpt({ s3PublicBase })} placeholder="https://cdn.alanin.com" />
          </Row>
        </>
      )}
      {target === 'http' && (
        <>
          <Row title="Yükleme adresi">
            <Input value={opt.shareHttpUrl} onChange={(shareHttpUrl) => setOpt({ shareHttpUrl })} placeholder="https://sunucum.com/upload" />
          </Row>
          <Row title="Erişim belirteci (isteğe bağlı)" text="Authorization: Bearer başlığıyla gönderilir.">
            <SecretField name="http-token" saved={secrets.http} onSaved={load} placeholder="Token" />
          </Row>
        </>
      )}
      {target && (
        <>
          <Row title="Varsayılan gizlilik">
            <Choice value={opt.sharePrivacy || 'unlisted'} onChange={(sharePrivacy) => setOpt({ sharePrivacy })} options={PRIVACY} />
          </Row>
          <Row title="Bağlantı süresi" text="Süre dolunca dosya depolamandan silinir (S3). Kendi sunucuna süre bilgisi gönderilir.">
            <Choice value={opt.shareExpiryDays ?? 14} onChange={(v) => setOpt({ shareExpiryDays: Number(v) })} options={EXPIRY} />
          </Row>
          <Row title="Otomatik yükleme" text="Yeni klipler için bağlantı kendiliğinden oluşturulsun mu?">
            <Choice value={opt.autoUpload || 'never'} onChange={(autoUpload) => setOpt({ autoUpload })} options={[['never', 'Asla'], ['now', 'Hemen'], ['on_game_exit', 'Oyun kapanınca']]} />
          </Row>
        </>
      )}
      <Row title="Discord webhook" text="Klip görüntüleyicideki “Discord'a gönder” ve otomatik gönderim bu kanala yapılır (sunucuya göre 10-25 MB sınırı).">
        <SecretField name="discord-webhook" saved={secrets.discord} onSaved={load} placeholder="https://discord.com/api/webhooks/…" />
      </Row>
      <Row
        title="Discord durumu (Rich Presence)"
        text="Discord profilinde Medal gibi “AxT Capture · with Counter-Strike 2 · Bu oturumda 12 klip” gösterir. discord.com/developers/applications adresinde “AxT Capture” adlı bir uygulama oluştur ve Application ID'sini buraya yapıştır. Boş bırakılırsa kapalıdır."
      >
        <Input value={opt.discordPresenceId || ''} onChange={(discordPresenceId) => setOpt({ discordPresenceId: discordPresenceId.trim() })} placeholder="Application ID (ör. 1234567890123456789)" />
      </Row>
    </>
  );
}
