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
      className="soft-notice fixed inset-x-3 bottom-24 z-[60] mx-auto max-w-sm rounded-2xl border p-4 md:bottom-6 md:left-auto md:right-6 md:mx-0"
    >
      <p className="text-sm font-semibold">Pembaruan tersedia</p>
      <p className="mt-1 text-xs soft-muted">Muat ulang untuk memakai versi terbaru SIMAK.</p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="min-h-11 rounded-xl px-4 text-xs font-semibold soft-secondary"
        >
          Nanti
        </button>
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="min-h-11 rounded-xl soft-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
        >
          Muat ulang
        </button>
      </div>
    </div>
  );
}
