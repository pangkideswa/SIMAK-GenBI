import { createContext, useContext } from 'react';
import {
  DEFAULT_MUBES_AWARDS,
  resolveTopVotedBphWinner,
  type MubesAwardsState,
} from '../lib/awardsSync';
import { practiceRpc } from '../lib/awardPractice';

export type Control = {
  organizer?: boolean;
  revision?: number;
  draftData?: {
    rubric?: { label: string; weight: number }[];
    agenda?: string[];
    work?: Record<string, string[]>;
    start?: string;
    end?: string;
    activityTarget?: number;
    delegationTarget?: number;
    excluded?: string[];
  };
  history?: { action: string; time: string; name: string }[];
};
export function Changes({ round }: { round: Control }) {
  const labels: Record<string, string> = {
    save: 'Draf disimpan',
    open: 'Data diverifikasi dan dikunci',
    close: 'Penilaian ditutup',
    publish: 'Pemenang diumumkan',
  };
  return (
    <div className="space-y-2">
      <p>
        {round.organizer
          ? 'BPH · Periksa data sebelum mengunci.'
          : 'Super Admin · Dapat menyiapkan draf dan memantau. Keputusan akhir oleh BPH.'}
      </p>
      {round.history?.length ? (
        <details>
          <summary className="cursor-pointer text-indigo-700">
            Riwayat · {labels[round.history[0].action]} oleh{' '}
            {round.history[0].name}
          </summary>
          {round.history.map((entry, i) => (
            <p key={i}>
              {new Date(entry.time).toLocaleString('id-ID', {
                timeZone: 'Asia/Jakarta',
              })}{' '}
              WIB · {entry.name} · {labels[entry.action]}
            </p>
          ))}
        </details>
      ) : null}
    </div>
  );
}
export const Simulation = createContext<{
  role: string;
  division: string;
} | null>(null);
export function usePractice() {
  const sim = useContext(Simulation);
  if (!sim) return null;
  const key = 'simak:award:practice:legacy:' + sim.division;
  function read(): MubesAwardsState {
    return (
      JSON.parse(sessionStorage.getItem(key) || 'null') || {
        ...DEFAULT_MUBES_AWARDS,
        isPublished: false,
        isVotingOpen: false,
        winners: {},
        bphVotes: {},
        voterNpms: [],
      }
    );
  }
  function save(data: Partial<MubesAwardsState>) {
    const state = { ...read(), ...data };
    sessionStorage.setItem(key, JSON.stringify(state));
    return state;
  }
  return {
    read,
    save,
    publish: (
      status: boolean,
      candidates: Parameters<typeof resolveTopVotedBphWinner>[1],
      open?: boolean,
    ) => {
      const state = read(),
        winner = resolveTopVotedBphWinner(state, candidates);
      return save({
        isPublished: status,
        isVotingOpen: open ?? false,
        winners:
          status && winner
            ? {
                ...state.winners,
                'bph-terbaik': {
                  ...DEFAULT_MUBES_AWARDS.winners['bph-terbaik'],
                  ...winner,
                },
              }
            : state.winners,
      });
    },
    vote: (npm: string, candidate: string) => {
      const s = read();
      if (!s.isVotingOpen || s.voterNpms.includes(npm))
        return { success: false, message: 'Suara tidak dapat dikirim.' };
      save({
        voterNpms: [...s.voterNpms, npm],
        bphVotes: {
          ...s.bphVotes,
          [candidate]: (s.bphVotes[candidate] || 0) + 1,
        },
      });
      return { success: true, message: 'Suara simulasi tersimpan di tab ini.' };
    },
    rpc: (category: string, season: string, action: string, data: object) =>
      practiceRpc(sessionStorage, sim, category, season, action, data),
  };
}
export function PracticeNotice() {
  const sim = useContext(Simulation);
  if (!sim) return null;
  return (
    <aside className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
      <b>Simulasi Reward Mubes · {sim.division}</b>
      <p>
        Data latihan hanya tersimpan di tab ini. Gunakan pemilih peran untuk
        berganti antara BPH, Kadiv dan anggota di divisi yang sama. Contoh
        memakai satu orang per peran dengan kehadiran penuh.
      </p>
      <button
        type="button"
        className="mt-2 font-bold underline"
        onClick={() => {
          if (confirm('Hapus semua latihan Award di tab ini?')) {
            Object.keys(sessionStorage)
              .filter((k) => k.startsWith('simak:award:practice:'))
              .forEach((k) => sessionStorage.removeItem(k));
            window.dispatchEvent(new Event('reset-award-practice'));
          }
        }}
      >
        Ulangi simulasi
      </button>
    </aside>
  );
}
