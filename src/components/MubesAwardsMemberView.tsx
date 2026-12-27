import {PracticeNotice,usePractice} from './AwardSession';
import { ActiveMemberAward } from './ActiveMemberAward';
import { KadivAward } from './KadivAward';
import React, { useState, useEffect } from 'react';
import {
  Trophy,
  CheckCircle2,
  Lock,
  RefreshCw,
  Check,
  Vote,
} from 'lucide-react';
import {
  getMubesAwardsState,
  fetchMubesAwardsCloud,
  submitBphVote,
  initMubesAwardsRealtime,
  sanitizeAwardsState,
  resolveTopVotedBphWinner,
  MubesAwardsState,
  MUBES_AWARD_CATEGORIES,
  DEFAULT_MUBES_AWARDS,
} from '../lib/awardsSync';
import { normalizeStudentId } from '../lib/memberSync';
import { sanitizeMemberIdentity } from '../lib/attendanceSync';

interface BphCandidateMember {
  npm: string;
  nim?: string;
  full_name?: string;
  fullName?: string;
  jabatan?: string;
  division?: string;
  avatar_url?: string | null;
}

interface MubesAwardsMemberViewProps {
  currentUser: {
    id: string;
    fullName: string;
    role: string;
    npm?: string;
    nim?: string;
    division?: string;
  };
  bphMembers?: BphCandidateMember[];
  onToast?: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const DEFAULT_FALLBACK_BPH: BphCandidateMember[] = [
  { npm: '2405101088', fullName: 'Muhamad Agung Aprizal', full_name: 'Muhamad Agung Aprizal', jabatan: 'Ketua Umum', division: 'BPH' },
  { npm: '2323101002', fullName: 'Fitri Indriyani', full_name: 'Fitri Indriyani', jabatan: 'Penerima Beasiswa Baru', division: 'Belum Ada Divisi' },
  { npm: '2414101058', fullName: 'Muhamad Fahmi', full_name: 'Muhamad Fahmi', jabatan: 'Penerima Beasiswa Baru', division: 'Belum Ada Divisi' },
];

export const MubesAwardsMemberView: React.FC<MubesAwardsMemberViewProps> = (props) => {
  const [reset,setReset]=useState(0);
  useEffect(()=>{const refresh=()=>setReset(v=>v+1);window.addEventListener('reset-award-practice',refresh);return ()=>window.removeEventListener('reset-award-practice',refresh)},[]);
  return <AwardsContent key={reset} {...props}/>;
};
const AwardsContent: React.FC<MubesAwardsMemberViewProps> = ({
  currentUser,
  bphMembers = [],
  onToast,
}) => {
  const practice=usePractice();
  const [awardsState, setAwardsState] = useState<MubesAwardsState>(() => (practice?.read() ?? getMubesAwardsState()));
  const [selectedBphNpm, setSelectedBphNpm] = useState<string>('');
  const [isSubmittingVote, setIsSubmittingVote] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const handleManualSync = async () => {
    setIsSyncing(true);
    const cloud = practice?practice.read():await fetchMubesAwardsCloud();
    setAwardsState(cloud);
    setIsSyncing(false);
    if (onToast) onToast(practice?'Data latihan dimuat ulang.':'Data penghargaan telah diperbarui dari server cloud.', 'info');
  };

  // Safe guarded state
  const safeState = sanitizeAwardsState(awardsState);
  const cleanUserNpm = normalizeStudentId(currentUser?.npm || currentUser?.nim || '');
  const voterList = Array.isArray(safeState.voterNpms) ? safeState.voterNpms : [];
  const hasVoted = Boolean(cleanUserNpm && voterList.includes(cleanUserNpm));
  const isBphUser = currentUser?.role === 'admin' || (currentUser?.division || '').toUpperCase() === 'BPH';

  useEffect(() => {
    if(practice)return;
    const handleSync = () => setAwardsState(getMubesAwardsState());
    window.addEventListener('simak_awards_sync', handleSync);
    window.addEventListener('storage', handleSync);
    const cleanupRealtime = initMubesAwardsRealtime((state) => {
      if (state) setAwardsState(sanitizeAwardsState(state));
    });
    return () => {
      window.removeEventListener('simak_awards_sync', handleSync);
      window.removeEventListener('storage', handleSync);
      cleanupRealtime();
    };
  }, []);

  const handleVote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBphNpm) {
      if (onToast) onToast('Pilih salah satu kandidat BPH terlebih dahulu.', 'warning');
      return;
    }

    setIsSubmittingVote(true);
    try {
      const result = practice?practice.vote(cleanUserNpm,selectedBphNpm):await submitBphVote(cleanUserNpm, selectedBphNpm);
      if (result.success) {
        if (onToast) onToast(result.message, 'success');
        setAwardsState((practice?.read() ?? getMubesAwardsState()));
      } else {
        if (onToast) onToast(result.message, 'error');
      }
    } catch {
      if (onToast) onToast('Terjadi kendala saat mencatat suara. Silakan coba kembali.', 'error');
    } finally {
      setIsSubmittingVote(false);
    }
  };

  // Pastikan daftar kandidat tidak pernah kosong melompong
  const candidateList =
    Array.isArray(bphMembers) && bphMembers.length > 0 ? bphMembers : DEFAULT_FALLBACK_BPH;

  return (
    <div className="space-y-6">
      <PracticeNotice/>
      <ActiveMemberAward key={"active-"+safeState.academicYear} season={safeState.academicYear} />
      <KadivAward key={safeState.academicYear} season={safeState.academicYear} />
      {/* 1. SEKSI E-VOTING BPH TERBAIK (Khusus pemilih non-BPH & hanya tampil saat dibuka oleh BPH/Super Admin) */}
      {!isBphUser && (
        !safeState.isVotingOpen ? (
          <div className="p-6 rounded-[28px] bg-slate-50 border border-dashed border-slate-200 text-center space-y-2">
            <Vote className="w-7 h-7 text-slate-300 mx-auto" />
            <h3 className="text-sm font-bold text-slate-700">
              Pemilihan BPH Terbaik Belum Dibuka
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Sesi voting rahasia untuk memilih BPH Terbaik akan dibuka langsung oleh BPH saat acara Mubes Award berlangsung.
            </p>
          </div>
        ) : (
        <div className="bg-gradient-to-br from-indigo-900 via-blue-900 to-slate-900 rounded-[32px] p-6 sm:p-8 text-white shadow-xl relative overflow-hidden border border-blue-700/40">
          <div className="relative z-10 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-lg sm:text-xl font-extrabold text-white">
                  Voting Rahasia: BPH Terbaik Pilihanmu
                </h3>
                <p className="text-xs text-blue-200 max-w-xl">
                  Beri apresiasi kepada pengurus Badan Pengurus Harian (BPH) yang dinilai paling responsif, berdedikasi, dan melayani anggota dengan baik.
                </p>
              </div>

              {hasVoted ? (
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-xs font-bold self-start sm:self-center">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Hak Suara Terpakai (Terkunci)</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-500/20 text-amber-300 border border-amber-400/40 text-xs font-bold self-start sm:self-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  <span>1 Akun = 1 Suara Anonim</span>
                </div>
              )}
            </div>

            {hasVoted ? (
              <div className="p-4 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 text-xs text-slate-200">
                Terima kasih telah berpartisipasi dalam voting Mubes GenBI UNMA. Pilihan suara Anda tersimpan secara rahasia dan akan diumumkan pada Hall of Fame Mubes.
              </div>
            ) : (
              <form onSubmit={handleVote} className="space-y-4 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {candidateList.map((rawBph) => {
                    const bph = sanitizeMemberIdentity(rawBph);
                    const bphId = normalizeStudentId(bph.npm || bph.nim || '');
                    const bphName = bph.full_name || bph.fullName || bphId;
                    const isSelected = selectedBphNpm === bphId;

                    return (
                      <label
                        key={bphId}
                        onClick={() => setSelectedBphNpm(bphId)}
                        className={`p-3.5 rounded-2xl border transition-colors cursor-pointer flex items-center gap-3 select-none ${
                          isSelected
                            ? 'bg-blue-600/40 border-cyan-400 ring-2 ring-cyan-400 shadow-lg'
                            : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                        }`}
                      >
                        <input
                          type="radio"
                          name="bph_candidate"
                          value={bphId}
                          checked={isSelected}
                          onChange={() => setSelectedBphNpm(bphId)}
                          className="hidden"
                        />
                        <div
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                              : 'border-slate-400'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{bphName}</p>
                          <p className="text-[10px] text-cyan-200/80 font-mono">
                            {bph.jabatan || 'Pengurus BPH'} &bull; {bphId}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmittingVote || !selectedBphNpm}
                    className="w-full sm:w-auto px-6 py-3 bg-blue-500 hover:bg-blue-400 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingVote ? 'Mengirim Suara...' : 'Kirim Suara Rahasia (Kunci Pilihan)'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
        )
      )}

      {/* 2. PANGGUNG PENGHARGAAN (HALL OF FAME MUBES) */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-500" />
              <span>Hall of Fame: Peraih Penghargaan Mubes</span>
            </h3>
            <p className="text-xs text-slate-500">
              Apresiasi resmi akhir kepengurusan bagi pengurus, anggota, dan divisi terbaik GenBI UNMA.
            </p>
          </div>

          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 text-xs font-bold transition flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            title="Periksa pembaruan status dari server cloud"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-600' : ''}`} />
            <span className="hidden sm:inline">{isSyncing ? 'Memeriksa...' : practice ? 'Muat latihan' : 'Cek Status Cloud'}</span>
          </button>
        </div>

        {!safeState.isPublished ? (
          <div className="p-8 rounded-[28px] bg-slate-50 border border-dashed border-slate-200 text-center space-y-2">
            <Lock className="w-8 h-8 text-slate-300 mx-auto" />
            <h4 className="text-sm font-bold text-slate-700">Penghargaan Masih Dirahasiakan</h4>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              BPH sedang merampungkan kurasi dan voting. Pengumuman peraih reward akan dibuka resmi saat prosesi awarding Musyawarah Besar berlangsung.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {MUBES_AWARD_CATEGORIES.filter(cat => !['kadiv-terbaik','anggota-paling-aktif'].includes(cat.id)).map((cat, idx) => {
              const baseWinner = (safeState.winners && safeState.winners[cat.id]) || DEFAULT_MUBES_AWARDS.winners[cat.id];
              const topVotedBph =
                cat.id === 'bph-terbaik' ? resolveTopVotedBphWinner(safeState, candidateList) : null;
              const winner = topVotedBph
                ? { ...baseWinner, ...topVotedBph }
                : baseWinner;
              return (
                <div
                  key={cat.id}
                  className="p-4 rounded-3xl bg-gradient-to-br from-amber-500/10 via-yellow-500/5 to-amber-600/10 border-2 border-amber-300 shadow-xs hover:shadow-md transition space-y-2.5 relative overflow-hidden flex flex-col justify-between"
                >
                  <div className="space-y-1">
                    <span className="inline-block px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[9px] font-black uppercase tracking-wider shadow-xs">
                      #{idx + 1} &bull; {cat.title}
                    </span>
                    <h5 className="text-xs font-black text-slate-900 line-clamp-1">
                      {winner?.winnerName || 'Belum Diumumkan'}
                    </h5>
                    {winner?.winnerDivision && (
                      <p className="text-[10px] text-slate-500 font-medium">
                        {winner.winnerDivision}
                      </p>
                    )}
                  </div>

                  {winner?.notes && (
                    <p className="text-[10px] text-slate-600 italic line-clamp-2 border-t border-amber-200/60 pt-1.5">
                      "{winner.notes}"
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default MubesAwardsMemberView;
