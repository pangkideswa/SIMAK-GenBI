import { SoftDialog } from './SoftDialog';
import React, { useRef } from 'react';
import { X, Printer, ShieldCheck, Award, CheckCircle2 } from 'lucide-react';
import { formatDateLongIndo } from '../lib/dateUtils';
import { DEFAULT_ROSTER_60 } from '../lib/defaultRoster';
import { normalizeStudentId } from '../lib/memberSync';
import { getPointSettings } from '../lib/pointSettings';
import type { MemberEvaluation } from '../types/database';

interface MemberReportModalProps {
  evaluation: MemberEvaluation;
  onClose: () => void;
}

export const MemberReportModal: React.FC<MemberReportModalProps> = ({
  evaluation,
  onClose,
}) => {
  const printRef = useRef<HTMLDivElement>(null);
  const pointSettings = getPointSettings();
  const izinSakitPoints = pointSettings.izinSakitPoints ?? 30;

  const handlePrint = () => {
    window.print();
  };

  const studentId = evaluation.npm || evaluation.nim || '-';
  const cleanNpm = normalizeStudentId(studentId);
  const rosterMatch = DEFAULT_ROSTER_60.find((m) => m.npm === cleanNpm);
  const studyProgram = evaluation.study_program || rosterMatch?.study_program || '-';
  const semester = evaluation.semester ?? rosterMatch?.semester;
  const gender = evaluation.gender || rosterMatch?.gender;
  const penerimaan = evaluation.penerimaan ?? rosterMatch?.penerimaan;
  const seluruhHadir = evaluation.seluruh_hadir ?? evaluation.total_hadir ?? 0;
  const totalIzin = evaluation.total_izin ?? 0;
  const totalSakit = evaluation.total_sakit ?? 0;
  const delegasiCount = evaluation.delegasi_count ?? 0;
  const keaktifanCount = evaluation.keaktifan_count ?? 0;

  const roleName =
    (evaluation as any).jabatan ||
    rosterMatch?.jabatan ||
    (evaluation.role === 'admin'
      ? 'BPH / Pengurus Harian'
      : evaluation.role === 'kadiv'
      ? 'Kepala Divisi'
      : 'Anggota Aktif');

  const isRecommended =
    evaluation.predicate === 'Sangat Aktif' || evaluation.predicate === 'Aktif';

  const recommendationText =
    evaluation.predicate === 'Sangat Aktif'
      ? 'SANGAT DIREKOMENDASIKAN UNTUK PERPANJANGAN BEASISWA BANK INDONESIA (PREDIKAT SANGAT AKTIF)'
      : evaluation.predicate === 'Aktif'
      ? 'DIREKOMENDASIKAN UNTUK PERPANJANGAN BEASISWA BANK INDONESIA (PREDIKAT AKTIF)'
      : 'PERLU PEMBINAAN & EVALUASI KHUSUS DARI PENGURUS BPH & PEMBINA';

  return (
    <SoftDialog label="Rapor anggota" printable className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto print:p-0 print:bg-white">
      {/* Printable Area Wrapper */}
      <div className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl overflow-hidden my-auto border border-slate-200 print:shadow-none print:border-none print:m-0 print:w-full print:rounded-none">
        {/* Header Action Bar (Hidden on Print) */}
        <div className="px-4 sm:px-6 py-3 sm:py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Award className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-black tracking-wide uppercase truncate">
              Rapor Keaktifan & Rekomendasi Beasiswa Bank Indonesia
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handlePrint}
              className="px-3 sm:px-4 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Cetak / Simpan PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button data-dismiss aria-label="Tutup"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Formal Document Body */}
        <div
          ref={printRef}
          className="p-4 sm:p-10 text-slate-800 space-y-6 print:p-8 bg-white"
        >
          {/* Formal Kop Surat Bank Indonesia & GenBI UNMA */}
          <div className="border-b-2 border-slate-900 pb-4 flex items-center justify-between gap-2 sm:gap-4 print:gap-4">
            <div className="w-11 h-11 sm:w-16 sm:h-16 print:w-16 print:h-16 rounded-xl bg-white flex items-center justify-center shrink-0 p-1 border border-slate-200">
              <img
                src="/logo-BI.png"
                alt="Logo Bank Indonesia"
                className="w-full h-full object-contain"
              />
            </div>

            <div className="text-center flex-1 space-y-0.5">
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-600">
                KANTOR PERWAKILAN BANK INDONESIA CIREBON
              </h2>
              <h1 className="text-base sm:text-lg font-black uppercase text-slate-950 tracking-tight">
                KOMUNITAS GENERASI BARU INDONESIA (GenBI)
              </h1>
              <p className="text-xs font-bold text-slate-800">
                KOMISARIAT UNIVERSITAS MAJALENGKA (UNMA)
              </p>
              <p className="text-[10px] text-slate-500">
                Jl. K.H. Abdul Halim No. 103, Majalengka Kulon, Majalengka, Jawa Barat 45418
              </p>
            </div>

            <div className="w-11 h-11 sm:w-16 sm:h-16 print:w-16 print:h-16 rounded-xl bg-white flex items-center justify-center shrink-0 p-1 border border-slate-200">
              <img
                src="/logo-genbi.png"
                alt="Logo GenBI UNMA"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          {/* Judul Dokumen & Nomor */}
          <div className="text-center space-y-1">
            <h3 className="text-sm sm:text-base font-black text-slate-950 underline tracking-wide uppercase">
              RAPOR EVALUASI KEAKTIFAN & SURAT REKOMENDASI PENERIMA BEASISWA
            </h3>
            <p className="text-[10px] font-mono text-slate-500 font-bold">
              NOMOR: {studentId}/SK-EVAL/GENBI-UNMA/{new Date().getFullYear()}
            </p>
          </div>

          {/* Narasi Pembuka */}
          <p className="text-xs leading-relaxed text-slate-700 text-justify">
            Berdasarkan hasil evaluasi sistemik presensi kehadiran kegiatan, rapat pleno, dan keterlibatan aktif pelaksanaan Program Kerja (Proker) Komunitas Generasi Baru Indonesia (GenBI) Universitas Majalengka periode berjalan, Badan Pengurus Harian (BPH) dengan ini menerangkan data keaktifan atas mahasiswa:
          </p>

          {/* Identitas Mahasiswa */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Nama Lengkap</span>
              <span className="font-black text-slate-950 text-sm">{evaluation.full_name}</span>
            </div>

            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Nomor Pokok Mahasiswa (NPM)</span>
              <span className="font-mono font-bold text-slate-900">{studentId}</span>
            </div>

            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Program Studi</span>
              <span className="font-bold text-slate-800">{studyProgram}</span>
            </div>

            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Semester / L-P / Penerimaan</span>
              <span className="font-bold text-slate-800">
                {semester ? `Semester ${semester}` : '-'}
                {gender ? ` • ${gender}` : ''}
                {penerimaan ? ` • Penerimaan Ke-${penerimaan}` : ''}
              </span>
            </div>

            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Divisi Kepengurusan</span>
              <span className="font-bold text-slate-800">{evaluation.division}</span>
            </div>

            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Jabatan / Amanah</span>
              <span className="font-bold text-slate-800">{roleName}</span>
            </div>
          </div>

          {/* Rincian Evaluasi Keaktifan (Standar 3 Pilar BPH) */}
          <div className="space-y-2">
            <h4 className="text-xs font-black uppercase text-slate-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
              <span>Rekapitulasi 3 Pilar Keaktifan & Akumulasi Poin (Standar BPH)</span>
            </h4>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[520px] sm:min-w-0 text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-2.5 text-center">Hadir (+{pointSettings.defaultEventPoints})</th>
                    <th className="py-2.5 px-2.5 text-center">Izin (+{izinSakitPoints})</th>
                    <th className="py-2.5 px-2.5 text-center">Sakit (+{izinSakitPoints})</th>
                    <th className="py-2.5 px-2.5 text-center">Delegasi (+{pointSettings.delegasiPoints})</th>
                    <th className="py-2.5 px-2.5 text-center">Keaktifan (+100)</th>
                    <th className="py-2.5 px-3 text-right">Total Poin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                  <tr>
                    <td className="py-3 px-2.5 text-center font-bold text-emerald-700">{seluruhHadir}</td>
                    <td className="py-3 px-2.5 text-center font-bold text-blue-700">{totalIzin}</td>
                    <td className="py-3 px-2.5 text-center font-bold text-amber-700">{totalSakit}</td>
                    <td className="py-3 px-2.5 text-center font-bold text-indigo-700">{delegasiCount}</td>
                    <td className="py-3 px-2.5 text-center font-bold text-purple-700">{keaktifanCount}</td>
                    <td className="py-3 px-3 text-right font-black text-blue-700 text-sm">+{evaluation.total_points} Poin</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[10px] text-slate-500">
              * Alfa: {evaluation.total_alfa} sesi (0 poin) • Persentase Kehadiran Kegiatan: {evaluation.attendance_percentage}%
            </p>
          </div>

          {/* Predikat & Rekomendasi Resmi Bank Indonesia */}
          <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-900">
                Predikat Keaktifan:
              </span>
              <span
                className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wide border ${
                  evaluation.predicate === 'Sangat Aktif'
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                    : evaluation.predicate === 'Aktif'
                    ? 'bg-blue-100 text-blue-900 border-blue-300'
                    : 'bg-rose-100 text-rose-900 border-rose-300'
                }`}
              >
                {evaluation.predicate}
              </span>
            </div>

            <div className="pt-1 border-t border-blue-200/60">
              <span className="text-[10px] font-black text-slate-500 uppercase block">
                Status Rekomendasi Beasiswa:
              </span>
              <p
                className={`text-xs font-black ${
                  isRecommended ? 'text-emerald-800' : 'text-rose-700'
                }`}
              >
                {recommendationText}
              </p>
            </div>
          </div>

          {/* Konfirmasi dan tanda tangan BPH */}
          <div className="pt-4 grid grid-cols-1 sm:grid-cols-12 print:grid-cols-12 gap-4 items-center sm:items-end print:items-end">
            <div className="sm:col-span-4 print:col-span-4 flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 mt-1">
                <ShieldCheck className="w-2.5 h-2.5 text-blue-600" />
                <span>Konfirmasi dokumen melalui BPH GenBI UNMA</span>
              </div>
            </div>

            {/* Kolom Tanda Tangan BPH / Pembina */}
            <div className="sm:col-span-8 print:col-span-8 text-center sm:text-right print:text-right space-y-1 text-xs">
              <p className="text-slate-600">
                Majalengka, {formatDateLongIndo(new Date())}
              </p>
              <p className="font-bold text-slate-900">
                Pengurus Komunitas GenBI Komisariat UNMA
              </p>
              <p className="text-[10px] text-slate-500">
                Badan Pengurus Harian (BPH)
              </p>

              {/* Stempel / Digital Sign Placeholder */}
              <div className="py-4 text-center inline-block sm:pr-6 print:pr-6">
                <div className="inline-block px-3 py-1 rounded-lg border-2 border-dashed border-blue-400 text-[10px] font-black text-blue-700 uppercase tracking-widest bg-blue-50/50">
                  RUANG PENGESAHAN BPH
                </div>
              </div>

              <p className="font-black text-slate-950 underline">
                Muhamad Agung Aprizal
              </p>
              <p className="text-[10px] text-slate-500 font-mono">
                Ketua Umum / BPH GenBI UNMA
              </p>
            </div>
          </div>
        </div>

        {/* Footer Modal Note */}
        <div className="px-8 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 print:hidden">
          <span>* Dokumen ini di-generate otomatis secara resmi dari SIMAK GENBI UNMA.</span>
          <button
            onClick={onClose}
            className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </SoftDialog>
  );
};
