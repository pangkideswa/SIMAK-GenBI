import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from 'react';
import { supabase } from '../lib/supabase';
import { inPeriod } from '../lib/activeMemberMetrics';
import { usePractice } from './AwardSession';

type Item = {
  id: string;
  title: string;
  category: string;
  date: string;
  reason: string | null;
};
type Agenda = {
  start: string;
  end: string;
  items: Item[];
  events: string[];
  hits: Record<string, number>;
  alfa?: Record<string, number>;
  version: number;
  locked: boolean;
  invalid?: boolean;
  updated?: string;
  editor?: string;
};
const Shared = createContext<{
  saved?: Agenda;
  ready: boolean;
  refresh: () => void;
}>({ ready: false, refresh: () => {} });
export const useAgenda = () => useContext(Shared);
export function AwardAgenda({
  season,
  children,
}: {
  season: string;
  children: ReactNode;
}) {
  const practice = usePractice();
  const [saved, setSaved] = useState<Agenda>();
  const [start, from] = useState(''),
    [end, to] = useState('');
  const [ids, select] = useState<string[]>([]);
  const [busy, loading] = useState(false),
    [error, fail] = useState('');
  const items = saved?.items.filter((e) => inPeriod(e.date, start, end)) ?? [];
  const eligible = items.filter((e) => !e.reason).map((e) => e.id);
  const selected = eligible.filter((id) => ids.includes(id));
  const dirty =
    !!saved &&
    (saved.invalid ||
      start !== saved.start ||
      end !== saved.end ||
      selected.length !== saved.events.length ||
      selected.some((id) => !saved.events.includes(id)));
  const ready = !!saved && !busy && !dirty && !error && selected.length > 0;
  async function load(save = false) {
    loading(true);
    fail('');
    try {
      const data = {
        version: saved?.version ?? 0,
        start,
        end,
        events: selected,
      };
      const action = save ? 'save' : 'read';
      const response = practice
        ? practice.rpc('award_agenda', season, action, data)
        : await supabase.rpc('award_agenda', {
            p_season: season,
            p_action: action,
            p_data: data,
          });
      if (response.error) throw response.error;
      const next = response.data as Agenda;
      setSaved(next);
      select(next.events);
      from(next.start);
      to(next.end);
    } catch (e: any) {
      fail(
        e.code === 'PGRST202'
          ? 'Pasang pembaruan SQL agenda bersama di Supabase.'
          : e.message || 'Agenda belum dapat dimuat.',
      );
    } finally {
      loading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [season]);
  const button =
    'rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 disabled:opacity-50';
  return (
    <Shared.Provider value={{ saved, ready, refresh: () => void load() }}>
      <section className="mubes-panel space-y-4 rounded-3xl border border-indigo-100 bg-white p-5 text-sm text-slate-900 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold">
            Agenda penilaian bersama · {season}
          </h3>
          <button
            className={button}
            disabled={busy}
            onClick={() => {
              if (!dirty || confirm('Buang pilihan yang belum disimpan?'))
                void load();
            }}
          >
            Muat ulang agenda
          </button>
        </div>
        <p>
          Pilih kegiatan yang wajib diikuti semua divisi untuk Anggota Teraktif
          dan Kepala Divisi Terbaik. Kehadiran terverifikasi di Supabase dan
          daftar agenda dikunci saat penilaian pertama dibuka.
        </p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {saved && (
          <>
            <fieldset
              disabled={busy || saved.locked}
              className="min-w-0 space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {['Mulai', 'Selesai'].map((label, i) => (
                  <label key={label}>
                    {label} (WIB)
                    <input
                      className="block w-full min-w-0 rounded-xl border p-2"
                      type="date"
                      value={i ? end : start}
                      onChange={(e) => (i ? to : from)(e.target.value)}
                    />
                  </label>
                ))}
              </div>
              {!saved.locked && (
                <div className="flex flex-wrap gap-2">
                  <button className={button} onClick={() => select(eligible)}>
                    Pilih semua
                  </button>
                  <button className={button} onClick={() => select([])}>
                    Hapus pilihan
                  </button>
                </div>
              )}
              <div className="max-h-80 divide-y overflow-auto">
                {items.map((e) => (
                  <label key={e.id} className="flex items-center gap-3 py-3">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-indigo-600"
                      disabled={!!e.reason}
                      checked={selected.includes(e.id)}
                      onChange={(ev) =>
                        select(
                          ev.target.checked
                            ? [...selected, e.id]
                            : selected.filter((v) => v !== e.id),
                        )
                      }
                    />
                    <span className="grow">
                      <b>{e.title}</b>
                      <small className="block text-slate-600">
                        {e.category} ·{' '}
                        {new Date(e.date).toLocaleDateString('id-ID', {
                          timeZone: 'Asia/Jakarta',
                        })}
                      </small>
                    </span>
                    {e.reason && (
                      <span className="text-xs font-semibold text-amber-800">
                        {e.reason}
                      </span>
                    )}
                  </label>
                ))}
                {!items.length && <p>Tidak ada agenda pada rentang ini.</p>}
              </div>
              <strong className="block">
                {selected.length} dari {eligible.length} agenda yang memenuhi
                syarat dipilih
              </strong>
              {!saved.locked && (
                <button
                  disabled={!start || !end || end < start}
                  className="rounded-xl bg-indigo-700 px-4 py-3 font-semibold text-white disabled:opacity-50"
                  onClick={() => load(true)}
                >
                  Simpan draf agenda
                </button>
              )}
            </fieldset>
            <p role="status" className="font-semibold text-indigo-800">
              {saved.locked
                ? 'Terkunci untuk kedua penghargaan'
                : dirty
                  ? 'Perubahan belum disimpan. Simpan draf sebelum membuka penilaian.'
                  : !selected.length
                    ? 'Pilih dan simpan setidaknya satu agenda untuk melanjutkan.'
                    : 'Pilihan tersimpan untuk kedua penghargaan.'}
            </p>
            {ready && (
              <details>
                <summary className="cursor-pointer font-semibold text-indigo-700">
                  Rekap kehadiran Supabase
                </summary>
                <p>
                  {Object.values(saved.hits).reduce((a, b) => a + b, 0)}{' '}
                  kehadiran terverifikasi dari{' '}
                  {Object.values(saved.hits).filter((n) => n > 0).length}{' '}
                  peserta. Setiap peserta dihitung maksimal sekali per agenda.
                </p>
              </details>
            )}
            {saved.updated && (
              <p>
                Disimpan oleh {saved.editor || 'pengelola'} ·{' '}
                {new Date(saved.updated).toLocaleString('id-ID', {
                  timeZone: 'Asia/Jakarta',
                })}{' '}
                WIB
              </p>
            )}
          </>
        )}
      </section>
      {children}
    </Shared.Provider>
  );
}
