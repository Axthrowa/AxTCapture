import React, { useEffect, useState } from 'react';
import { Captions, Clapperboard, Download, ListChecks, Minimize2, Sparkles, Upload } from 'lucide-react';
import { Button, Dialog } from '../components/ui';
import { call } from '../lib/desktop';
import { onEvent } from '../lib/events';
import { overall, running, sortJobs, stateText } from '../lib/jobs';

const KINDS = {
  export: ['Dışa aktarma', Clapperboard],
  compress: ['Sıkıştırma', Minimize2],
  upload: ['Yükleme', Upload],
  montage: ['Montaj', Sparkles],
  download: ['İndirme', Download],
  subtitle: ['Altyazı', Captions],
};

function JobRow({ job }) {
  const [label, Icon] = KINDS[job.kind] || KINDS.export;
  const active = running(job);
  return (
    <li className="flex items-center gap-3 border-b border-white/10 py-3 last:border-0">
      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-brand-400' : 'text-white/50'}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3 text-[12px]">
          <span className="truncate font-semibold" title={job.title}>{job.title}</span>
          <span className={`shrink-0 ${job.state === 'failed' ? 'text-red-300' : 'text-white/60'}`}>{stateText(job)}</span>
        </div>
        <div className="truncate text-[11px] text-white/50" title={job.detail}>{label}{job.detail && ` · ${job.detail}`}</div>
        {active && (
          <div role="progressbar" aria-label={job.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.value == null ? undefined : Math.round(job.value * 100)} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className={`h-full bg-brand-400 transition-[width] ${job.value == null ? 'w-full animate-pulse opacity-40' : ''}`} style={job.value == null ? undefined : { width: `${job.value * 100}%` }} />
          </div>
        )}
      </div>
      {active && <Button onClick={() => call('job_cancel', { id: job.id })} aria-label={`İptal: ${job.title}`}>İptal</Button>}
    </li>
  );
}

/** Üst çubuktaki "İşler" düğmesi ve tüm uzun işlerin listesi. */
export default function Jobs() {
  const [jobs, setJobs] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const stop = onEvent('jobs', (e) => setJobs(e.payload));
    call('jobs_list').then(setJobs).catch(() => {});
    return stop;
  }, []);
  const active = jobs.filter(running).length;
  const value = overall(jobs);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="İşler: dışa aktarma, sıkıştırma, yükleme, montaj"
        className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-semibold ${active ? 'bg-brand-400/15 text-brand-300' : 'bg-white/5 text-white/60 hover:text-white'}`}
      >
        <ListChecks className="h-4 w-4" />
        {active ? `${active} iş${value == null ? '' : ` · %${Math.round(value * 100)}`}` : 'İşler'}
      </button>
      {open && (
        <Dialog title="İşler" icon={ListChecks} onClose={() => setOpen(false)} className="w-[520px]" subtitle={active ? `${active} iş sürüyor; pencereyi kapatsan da devam eder.` : 'Süren iş yok.'}>
          {jobs.length > 0 && <ul className="mt-3">{sortJobs(jobs).map((job) => <JobRow key={job.id} job={job} />)}</ul>}
          {jobs.length > active && <div className="mt-3 flex justify-end"><Button onClick={() => call('jobs_clear')}>Bitenleri temizle</Button></div>}
        </Dialog>
      )}
    </>
  );
}
