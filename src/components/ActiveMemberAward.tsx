import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { loadAgenda, syncTombstonesFromCloud } from '../lib/eventSync';
import { loadAwardAttendance } from '../lib/awardAttendance';
import { normalizeStudentId } from '../lib/memberSync';
import {
  activeMemberMetrics,
  delegationEvent,
  inPeriod,
  type AwardEvent,
} from '../lib/activeMemberMetrics';
import { AwardBallot } from './KadivAward';

const criteria = [
  'Tanggung jawab',
  'Kontribusi program kerja',
  'Kerja sama tim',
  'Kualitas hasil pekerjaan',
  'Inisiatif dan kreativitas',
  'Kedisiplinan dan etika',
].map((label) => ({ label, weight: 5 }));
const stages = {
  draft: 'Persiapan',
  open: 'Penilaian dibuka',
  closed: 'Rekap akhir',
  published: 'Hasil resmi',
};
type Candidate = {
  person: string;
  name: string;
  division: string;
  npm?: string;
  submitted: boolean;
  received: number;
  expected: number;
  ready: boolean;
  rank: number;
  parts: number[];
  total: number;
  alfa: number;
};
type Round = {
  stage: keyof typeof stages;
  root?: boolean;
  members?: Candidate[];
  winner?: string;
  start: string;
  end: string;
  sessions: number;
  activityTarget: number;
  delegationTarget: number;
};
const button =
  'rounded-xl bg-indigo-600 px-4 py-2 text-white font-bold disabled:opacity-40';
const input =
  'block w-full min-w-0 rounded-xl border p-2 bg-white text-slate-900';

export function ActiveMemberAward({
  season,
  management = false,
}: {
  season: string;
  management?: boolean;
}) {
  const [round, setRound] = useState<Round>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<{
    events: AwardEvent[];
    rows: any[];
  }>();
  const year = Number(season.match(/20\d\d/)?.[0] || new Date().getFullYear());
  const [start, setStart] = useState(year + '-07-01'),
    [end, setEnd] = useState(year + 1 + '-06-30');
  const [activityTarget, setActivity] = useState(5),
    [delegationTarget, setDelegation] = useState(3);
  const [excluded, exclude] = useState<string[]>([]);
  const [query, search] = useState(''),
    [pending, onlyPending] = useState(false);
  const [choice, choose] = useState(''),
    [reason, note] = useState('');
  const members = round?.members || [];
  const root = management && round?.root;
  const stage = round?.stage;
  const leaders = members.filter((m) => m.rank === 1);
  async function send(action: string, data: object = {}) {
    setBusy(true);
    setError('');
    try {
      if (action === 'preview') {
        setSnapshot(undefined);
        await syncTombstonesFromCloud();
        const response = await fetch('/events-cloud.json', {
          cache: 'no-store',
        });
        if (!response.ok) throw Error('Tidak dapat memuat agenda.');
        const [events, rows] = await Promise.all([
          loadAgenda(await response.json()),
          loadAwardAttendance(members),
        ]);
        if (!rows.length)
          throw Error('Riwayat kosong. Periksa sumber data SIMAK.');
        setSnapshot({ events, rows });
        exclude([]);
        return;
      }
      const result = await supabase.rpc('active_member_award', {
        p_season: season,
        p_action: action,
        p_data: data,
      });
      if (result.error) throw result.error;
      setRound(result.data as Round);
      setSnapshot(undefined);
    } catch (e: any) {
      setError(
        e.code === 'PGRST202'
          ? 'Layanan Anggota Teraktif belum tersedia.'
          : e.message || 'Gagal memuat penilaian.',
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void send('read');
  }, [season]);
  const general =
    snapshot?.events.filter(
      (e) => !delegationEvent(e) && inPeriod(e.event_date, start, end),
    ) || [];
  const selected = new Set(
    general.filter((e) => !excluded.includes(e.id)).map((e) => e.id),
  );
  const metrics: Record<string, number[]> = {};
  if (snapshot)
    for (const m of members) {
      const npm = normalizeStudentId(m.npm);
      const rows = snapshot.rows.filter(
        (row) =>
          row.user_id === m.person ||
          (npm &&
            normalizeStudentId(row.npm || row.nim || row.member_npm) === npm),
      );
      metrics[m.person] = activeMemberMetrics(
        snapshot.events,
        rows,
        selected,
        start,
        end,
      );
    }
  return (
    <section className="space-y-4 rounded-3xl border border-indigo-100 bg-white p-5 text-sm text-slate-800 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">Anggota Teraktif · {season}</h3>
        <button
          className="font-semibold text-indigo-700"
          disabled={busy}
          onClick={() => send('read')}
        >
          {busy ? 'Memuat…' : 'Muat ulang'}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {stage && <strong className="text-indigo-700">{stages[stage]}</strong>}
      {round?.winner && (
        <p className="rounded-xl bg-amber-50 p-3 font-bold">
          Pemenang · {round.winner}
        </p>
      )}
      <details>
        <summary className="cursor-pointer font-semibold">
          Cara penilaian · 70% SIMAK dan 30% penilai
        </summary>
        <p>
          Kehadiran agenda umum maksimal 30 poin, keaktifan 25 dan delegasi 15.
          Setiap komponen dihitung sesuai proporsi terhadap jumlah agenda atau
          target, maksimal 100% per komponen.
        </p>
        <p>
          Enam kriteria dinilai secara pribadi. Rata-rata BPH dan nilai Kadiv
          masing-masing berbobot 15 poin. Jika seri, bandingkan empat kriteria
          pertama, lalu dua terakhir, lalu jumlah alfa paling sedikit. Jika
          masih sama, BPH bermusyawarah.
        </p>
      </details>
      {round?.start && (
        <p>
          {round.start} hingga {round.end} WIB · {round.sessions} agenda umum ·
          Target {round.activityTarget} keaktifan dan {round.delegationTarget}{' '}
          delegasi
        </p>
      )}
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {root && stage === 'draft' && (
          <>
            <button className={button} onClick={() => send('preview')}>
              Muat rekap SIMAK
            </button>
            {snapshot && (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label>
                    Mulai
                    <input
                      className={input}
                      type="date"
                      value={start}
                      onChange={(e) => setStart(e.target.value)}
                    />
                  </label>
                  <label>
                    Selesai
                    <input
                      className={input}
                      type="date"
                      value={end}
                      onChange={(e) => setEnd(e.target.value)}
                    />
                  </label>
                  <label>
                    Target keaktifan
                    <input
                      className={input}
                      type="number"
                      min={1}
                      value={activityTarget}
                      onChange={(e) => setActivity(+e.target.value)}
                    />
                  </label>
                  <label>
                    Target delegasi
                    <input
                      className={input}
                      type="number"
                      min={1}
                      value={delegationTarget}
                      onChange={(e) => setDelegation(+e.target.value)}
                    />
                  </label>
                </div>
                <strong>Agenda umum yang dihitung ({selected.size})</strong>
                {general.map((e) => (
                  <label className="block" key={e.id}>
                    <input
                      type="checkbox"
                      checked={selected.has(e.id)}
                      onChange={(ev) =>
                        exclude(
                          ev.target.checked
                            ? excluded.filter((id) => id !== e.id)
                            : [...excluded, e.id],
                        )
                      }
                    />{' '}
                    {e.title} · {e.event_date.slice(0, 10)}
                  </label>
                ))}
                <p>
                  Periksa kelengkapan data server, impor dan cache perangkat
                  sebelum mengunci rekap. Delegasi dihitung terpisah.
                </p>
                <div className="max-h-80 overflow-auto">
                  <table className="w-full text-left">
                    <thead className="sticky top-0 bg-indigo-50">
                      <tr>
                        {[
                          'Anggota',
                          'Hadir',
                          'Aktif',
                          'Delegasi',
                          'Alfa',
                          'Poin / 70',
                        ].map((h) => (
                          <th className="p-2" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {members.map((m) => {
                        const [a, b, c] = metrics[m.person];
                        return (
                          <tr key={m.person} className="border-b">
                            <td>
                              {m.name} · {m.division} ({m.npm || 'NPM kosong'})
                            </td>
                            {metrics[m.person].map((v, i) => (
                              <td key={i}>{v}</td>
                            ))}
                            <td>
                              {selected.size &&
                              activityTarget > 0 &&
                              delegationTarget > 0
                                ? (
                                    (30 * a) / selected.size +
                                    25 * Math.min(1, b / activityTarget) +
                                    15 * Math.min(1, c / delegationTarget)
                                  ).toFixed(2)
                                : '–'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button
                  className={button}
                  disabled={
                    !selected.size ||
                    !members.length ||
                    members.some((m) => !normalizeStudentId(m.npm)) ||
                    ![activityTarget, delegationTarget].every(
                      (n) => Number.isInteger(n) && n > 0,
                    )
                  }
                  onClick={() =>
                    confirm(
                      'Kunci rekap dan buka penilaian? Data tidak bisa diubah setelah dibuka.',
                    ) &&
                    send('open', {
                      settings: {
                        events: [...selected],
                        start,
                        end,
                        activityTarget,
                        delegationTarget,
                      },
                      metrics,
                    })
                  }
                >
                  Kunci rekap dan buka penilaian
                </button>
              </>
            )}
          </>
        )}
        {stage === 'open' && !round?.root && members.length > 0 && (
          <>
            <p>
              {members.filter((m) => m.submitted).length} dari {members.length}{' '}
              penilaian terkirim
            </p>
            <input
              className={input}
              placeholder="Cari nama atau divisi"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <label>
              <input
                type="checkbox"
                checked={pending}
                onChange={(e) => onlyPending(e.target.checked)}
              />{' '}
              Hanya yang belum dinilai
            </label>
            {members.map((m) => (
              <div
                key={m.person}
                hidden={
                  (pending && m.submitted) ||
                  !(m.name + ' ' + m.division)
                    .toLowerCase()
                    .includes(query.toLowerCase())
                }
              >
                <AwardBallot head={m} criteria={criteria} send={send} />
              </div>
            ))}
          </>
        )}
        {root && stage && stage !== 'draft' && (
          <>
            <div className="max-h-80 overflow-auto">
              {members.map((m) => (
                <div className="border-b py-2" key={m.person}>
                  <b>
                    {m.rank && '#' + m.rank + ' '}
                    {m.name} · {m.division}
                  </b>{' '}
                  · {m.received}/{m.expected} penilaian
                  {m.parts && (
                    <p>
                      Hadir {m.parts[0].toFixed(2)} · Aktif {m.parts[1].toFixed(2)} · Delegasi{' '}
                      {m.parts[2].toFixed(2)} · Penilai {m.parts[3].toFixed(2)} · Alfa {m.alfa} ·{' '}
                      <b>Total {m.total.toFixed(2)}</b>
                    </p>
                  )}
                </div>
              ))}
            </div>
            {stage === 'open' && (
              <button
                className={button}
                disabled={!members.length || members.some((m) => !m.ready)}
                onClick={() =>
                  confirm('Tutup penilaian dan hitung hasil akhir?') &&
                  send('close')
                }
              >
                Tutup penilaian
              </button>
            )}
            {stage === 'closed' && (
              <>
                {leaders.length > 1 && (
                  <>
                    <select
                      className={input}
                      value={choice}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="">Pilih hasil musyawarah BPH</option>
                      {leaders.map((m) => (
                        <option value={m.person} key={m.person}>
                          {m.name} · {m.division}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className={input}
                      placeholder="Alasan keputusan BPH"
                      value={reason}
                      onChange={(e) => note(e.target.value)}
                    />
                  </>
                )}
                <button
                  className={button}
                  disabled={
                    !leaders.length ||
                    (leaders.length > 1 &&
                      (!choice || reason.trim().length < 5))
                  }
                  onClick={() =>
                    confirm('Umumkan pemenang secara permanen?') &&
                    send('publish', {
                      candidate:
                        leaders.length === 1 ? leaders[0].person : choice,
                      reason,
                    })
                  }
                >
                  Umumkan pemenang
                </button>
              </>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}
