import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-24 z-[60] mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-lg md:bottom-6 md:left-auto md:right-6 md:mx-0"
    >
      <p className="text-sm font-semibold text-slate-900">Pembaruan tersedia</p>
      <p className="mt-1 text-xs text-slate-600">Muat ulang untuk memakai versi terbaru SIMAK.</p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="min-h-11 rounded-xl px-4 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100"
        >
          Nanti
        </button>
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="min-h-11 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
        >
          Muat ulang
        </button>
      </div>
    </div>
  );
}
