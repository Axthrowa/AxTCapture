import React from 'react';

// Çizim hatası tüm pencereyi boş bırakmasın. Kayıt Rust tarafında sürer, arayüzün yenilenmesinden etkilenmez.
export default class ErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[UI]', error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="min-h-screen flex items-center justify-center bg-[#0e0e10] p-6 text-slate-100">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="text-lg font-semibold">Arayüzde bir hata oluştu</h1>
          <p className="text-[13px] text-white/60">Kayıt arka planda sürüyor, kliplerin duruyor. Arayüzü yenileyip devam edebilirsin.</p>
          <p className="break-words rounded-lg bg-white/5 p-3 text-[12px] text-white/50">{String(error?.message || error)}</p>
          <button autoFocus onClick={() => window.location.reload()} className="h-9 rounded-lg bg-[#c6f432] px-4 text-[13px] font-semibold text-black hover:brightness-110">
            Arayüzü yenile
          </button>
        </div>
      </div>
    );
  }
}
