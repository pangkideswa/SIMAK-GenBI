export function DocumentVerificationView({ onGoToLogin }: { onGoToLogin: () => void }) {
  return (
    <main data-ui-theme="dark" className="min-h-screen grid place-items-center bg-slate-950 p-4">
      <section className="w-full max-w-md soft-notice rounded-3xl border p-6">
        <h1 className="text-lg font-bold">Rapor belum dapat diverifikasi secara daring</h1>
        <p className="mt-2 text-sm text-slate-300">
          Hubungi BPH GenBI Komisariat UNMA untuk mencocokkan rapor dengan dokumen yang mereka terbitkan.
        </p>
        <button type="button" onClick={onGoToLogin} className="soft-primary min-h-11 mt-5 rounded-xl px-4 py-2 text-sm font-semibold">
          Kembali ke SIMAK GenBI
        </button>
      </section>
    </main>
  );
}
