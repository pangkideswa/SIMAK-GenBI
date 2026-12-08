export function DocumentVerificationView({ onGoToLogin }: { onGoToLogin: () => void }) {
  return (
    <main className="min-h-screen grid place-items-center bg-slate-950 p-4">
      <section className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-white">
        <h1 className="text-lg font-bold">Rapor belum dapat diverifikasi secara daring</h1>
        <p className="mt-2 text-sm text-slate-300">
          Hubungi BPH GenBI Komisariat UNMA untuk mencocokkan rapor dengan dokumen yang mereka terbitkan.
        </p>
        <button type="button" onClick={onGoToLogin} className="mt-5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold">
          Kembali ke SIMAK GenBI
        </button>
      </section>
    </main>
  );
}
