import { useAgenda } from './AwardAgenda';
import { Changes, usePractice, type Control } from './AwardSession';
import { useEffect, useState } from 'react';
import { Crown, RefreshCw, CheckCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

const groups = [
  'Kinerja divisi',
  'Penilaian BPH',
  'Penilaian anggota',
  'Keaktifan pribadi',
];
const labels = [
  'Realisasi program kerja',
  'Kehadiran anggota',
  'Proker tepat waktu',
  'Laporan lengkap',
  'Kepemimpinan',
  'Tanggung jawab',
  'Koordinasi dan komunikasi',
  'Penyelesaian masalah',
  'Inisiatif dan inovasi',
  'Profesionalitas',
  'Kemampuan memimpin',
  'Keadilan pembagian tugas',
  'Keterbukaan terhadap masukan',
  'Dukungan kepada anggota',
  'Kenyamanan kerja',
  'Kehadiran Kadiv pada agenda wajib',
];
const defaults = labels.map((label, i) => ({
  label,
  weight: [15, 10, 5, 5, ...Array(11).fill(5), 10][i],
}));
const limits = [0, 4, 10, 15, 16];
const stages = {
  draft: 'Persiapan',
  open: 'Penilaian dibuka',
  closed: 'Rekap akhir',
  published: 'Hasil resmi',
};
type Head = {
  person: string;
  name: string;
  division: string;
  members: number;
  minimum: number;
  received: number;
  admins: number;
  bphReceived: number;
  submitted: boolean;
  ready: boolean;
  rank: number;
  total: number;
  parts: number[];
};
type Round = Control & {
  stage: keyof typeof stages;
  root?: boolean;
  kind?: string;
  rubric?: typeof defaults;
  heads?: Head[];
  winner?: string;
  admins?: number;
  sessions?: number;
  agenda?: { id: string; title: string; date: string }[];
};
type Send = (action: string, data?: object) => Promise<void>;
const input =
  'min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900';
const button =
  'rounded-xl bg-indigo-700 px-4 py-3 font-bold text-white hover:bg-indigo-800 disabled:opacity-40';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 space-y-3';
const format = (n: number) =>
  n.toLocaleString('id-ID', { maximumFractionDigits: 2 });

export function AwardBallot({
  head,
  criteria,
  expanded = false,
  send,
}: {
  head: Pick<Head, 'person' | 'name' | 'division' | 'submitted'>;
  criteria: typeof defaults;
  expanded?: boolean;
  send: Send;
}) {
  const [scores, setScores] = useState<number[]>(() => criteria.map(() => 0));
  const [reason, setReason] = useState('');
  const required = scores.some((v) => v === 1 || v === 5);
  return (
    <details className={card} open={expanded}>
      <summary className="cursor-pointer font-bold">
        {head.name} · {head.division}
        {head.submitted && (
          <span className="ml-2 text-emerald-700">✓ Terkirim</span>
        )}
      </summary>
      {!head.submitted && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              window.confirm(
                'Kirim penilaian untuk ' +
                  head.name +
                  '? Nilai yang dikirim tidak dapat diubah.',
              )
            )
              void send('submit', { candidate: head.person, scores, reason });
          }}
        >
          <p>
            1 Sangat kurang · 2 Kurang · 3 Sesuai harapan · 4 Baik · 5 Sangat
            baik
          </p>
          {criteria.map(({ label, weight }, i) => (
            <fieldset key={i}>
              <legend className="mb-1 font-semibold">
                {label} · {weight}%
              </legend>
              <div className="grid grid-cols-5 gap-1">
                {[1, 2, 3, 4, 5].map((v) => (
                  <label key={v} className="cursor-pointer">
                    <input
                      className="peer sr-only"
                      required
                      type="radio"
                      name={'score' + i}
                      value={v}
                      checked={scores[i] === v}
                      onChange={() =>
                        setScores((old) => old.map((s, j) => (i === j ? v : s)))
                      }
                    />
                    <span className="block rounded-lg border border-slate-200 py-3 text-center font-bold peer-checked:bg-indigo-700 peer-checked:text-white peer-focus-visible:ring-2">
                      {v}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <label className="block">
            Catatan{' '}
            {required
              ? 'wajib untuk skor 1 atau 5 (minimal 5 karakter)'
              : 'opsional'}
            <textarea
              className={input + ' mt-1 block w-full'}
              maxLength={1000}
              required={required}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh perilaku yang kamu amati"
            />
          </label>
          <button
            disabled={
              scores.includes(0) || (required && reason.trim().length < 5)
            }
            className={button}
          >
            Kirim penilaian
          </button>
        </form>
      )}
    </details>
  );
}

function Setup({ round, send }: { round: Round; send: Send }) {
  const [rubric, setRubric] = useState(round.draftData?.rubric ?? defaults);
  const total = rubric.reduce((s, r) => s + r.weight, 0);
  const heads = round.heads || [];
  const common = useAgenda();
  const agenda = common.saved?.events ?? [];
  const valid =
    heads.length > 0 &&
    !!round.admins &&
    heads.every((h) => h.members > 0) &&
    new Set(heads.map((h) => h.division)).size === heads.length;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const save =
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ===
          'save';
        if (save) {
          const work = Object.fromEntries(
            heads.map((h) => [h.person, data.getAll(h.person)]),
          );
          void send('save', { draft: { rubric, work } });
          return;
        }
        const work = Object.fromEntries(
          heads.map((h) => [h.person, data.getAll(h.person).map(Number)]),
        );
        if (
          window.confirm(
            'Buka penilaian? Rubrik, bobot, penilai, agenda dan capaian akan dikunci untuk periode ini.',
          )
        )
          void send('open', {
            rubric,
            work,
            agenda,
            agendaVersion: common.saved?.version,
            attendance: common.saved?.hits,
          });
      }}
    >
      <details className={card}>
        <summary className="cursor-pointer font-bold">
          Indikator dan bobot · {total}/100
        </summary>
        <p>
          Sesuaikan nama indikator dan bobot bulat. Urutan dan rumus otomatis
          tetap.
        </p>
        {groups.map((group, g) => (
          <div key={group} className="space-y-2">
            <h4 className="font-semibold">
              {group} ·{' '}
              {rubric
                .slice(limits[g], limits[g + 1])
                .reduce((sum, item) => sum + item.weight, 0)}
              %
            </h4>
            {rubric.slice(limits[g], limits[g + 1]).map((r, j) => {
              const i = limits[g] + j;
              return (
                <div key={i} className="flex items-center gap-1">
                  <input
                    className={input + ' flex-1'}
                    aria-label={'Nama ' + labels[i]}
                    required
                    minLength={3}
                    maxLength={100}
                    value={r.label}
                    readOnly={g === 0 || g === 3}
                    onChange={(e) =>
                      setRubric((old) =>
                        old.map((x, k) =>
                          k === i ? { ...x, label: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <input
                    className={input + ' w-16'}
                    aria-label={'Bobot ' + labels[i]}
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={r.weight || ''}
                    onChange={(e) =>
                      setRubric((old) =>
                        old.map((x, k) =>
                          k === i
                            ? { ...x, weight: Number(e.target.value) }
                            : x,
                        ),
                      )
                    }
                  />
                  %
                </div>
              );
            })}
          </div>
        ))}
      </details>
      <p className={card}>
        {common.ready
          ? agenda.length + ' agenda dari pilihan bersama.'
          : 'Simpan agenda bersama di atas sebelum membuka penilaian.'}
      </p>
      <h4 className="font-bold">
        Capaian program kerja · {heads.length} Kadiv · {round.admins} BPH
      </h4>
      <p>
        Gunakan target yang disepakati di awal periode. Isi jumlah program,
        termasuk nol jika belum terealisasi.
      </p>
      {!valid && (
        <p className="text-amber-800">
          Periksa profil aktif. Diperlukan BPH dan satu Kadiv per divisi peserta
          dengan minimal satu anggota.
        </p>
      )}
      {heads.map((h) => (
        <div key={h.person} className={card}>
          <strong>
            {h.name} · {h.division}
          </strong>
          <p>
            Minimal {Math.ceil(h.members * 0.8)} dari {h.members} anggota
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {['Target', 'Terlaksana', 'Tepat waktu', 'Laporan lengkap'].map(
              (label, i) => (
                <label key={label}>
                  {label}
                  <input
                    className={input + ' block w-full'}
                    type="number"
                    name={h.person}
                    defaultValue={round.draftData?.work?.[h.person]?.[i]}
                    min={i ? 0 : 1}
                    required
                  />
                </label>
              ),
            )}
          </div>
        </div>
      ))}
      <button type="submit" formNoValidate value="save" className={button}>
        Simpan draf bersama
      </button>
      {round.organizer && (
        <button
          className={button}
          disabled={!valid || total !== 100 || !common.ready}
        >
          Kunci dan buka penilaian
        </button>
      )}
    </form>
  );
}

function Progress({ round, send }: { round: Round; send: Send }) {
  const heads = round.heads || [];
  const top = heads.filter((h) => h.rank === 1);
  const [choice, setChoice] = useState('');
  const [reason, setReason] = useState('');
  const candidate = top.length === 1 ? top[0].person : choice;
  return (
    <>
      {heads.map((h) => (
        <div key={h.person} className={card}>
          <div className="flex flex-wrap justify-between gap-2">
            <strong>
              {h.name} · {h.division}
            </strong>
            {h.parts ? (
              <strong className="text-indigo-700">
                #{h.rank} · {format(h.total)}/100
              </strong>
            ) : (
              h.ready && (
                <CheckCircle2
                  aria-label="Lengkap"
                  className="text-emerald-700"
                />
              )
            )}
          </div>
          <p>
            Anggota {h.received}/{h.members} (minimal {h.minimum}) · BPH{' '}
            {h.bphReceived}/{h.admins}
          </p>
          <progress
            aria-label={'Partisipasi ' + h.division}
            className="w-full accent-indigo-600"
            max={h.members}
            value={h.received}
          />
          {h.parts?.map((n, i) => (
            <p key={i} className="flex justify-between">
              <span>{groups[i]}</span>
              <b>{format(n)}</b>
            </p>
          ))}
        </div>
      ))}
      {round.organizer && round.stage === 'open' && (
        <button
          className={button}
          disabled={!heads.length || !heads.every((h) => h.ready)}
          onClick={() => {
            if (
              window.confirm('Tutup penilaian secara permanen dan lihat rekap?')
            )
              void send('close');
          }}
        >
          Tutup dan lihat rekap
        </button>
      )}
      {round.organizer && round.stage === 'closed' && (
        <>
          {top.length > 1 && (
            <div className={card}>
              <strong>Nilai seri · Musyawarah BPH</strong>
              <select
                className={input + ' w-full'}
                aria-label="Pemenang hasil musyawarah"
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
              >
                <option value="">Pilih hasil musyawarah</option>
                {top.map((h) => (
                  <option key={h.person} value={h.person}>
                    {h.name}
                  </option>
                ))}
              </select>
              <textarea
                className={input + ' w-full'}
                aria-label="Catatan musyawarah"
                placeholder="Catat alasan keputusan BPH"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          )}
          <button
            className={button}
            disabled={
              !candidate || (top.length > 1 && reason.trim().length < 5)
            }
            onClick={() => {
              if (
                window.confirm(
                  'Umumkan pemenang Kadiv Terbaik kepada semua anggota sekarang?',
                )
              )
                void send('publish', { candidate, reason });
            }}
          >
            Umumkan pemenang Kadiv
          </button>
        </>
      )}
    </>
  );
}

export function KadivAward({
  season,
  management = false,
}: {
  season: string;
  management?: boolean;
}) {
  const practice = usePractice();
  const shared = useAgenda();
  const [round, setRound] = useState<Round>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(action: string, data: object = {}) {
    setBusy(true);
    setError('');
    try {
      const response = practice
        ? practice.rpc('kadiv_award', season, action, {
            ...data,
            revision: round?.revision ?? 0,
          })
        : await supabase.rpc('kadiv_award', {
            p_season: season,
            p_action: action,
            p_data: { ...data, revision: round?.revision ?? 0 },
          });
      if (response.error) throw response.error;
      setRound(response.data as Round);
      if (action === 'open') shared.refresh();
    } catch (err: any) {
      setError(
        err.code === 'PGRST202'
          ? 'Fitur penilaian Kadiv belum tersedia di server.'
          : err.message || 'Gagal memuat data. Coba lagi.',
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void send('read');
  }, [season]);
  const rubric = round?.rubric || defaults;
  const root = management && round?.root;
  return (
    <section className="mubes-panel space-y-4 rounded-3xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-slate-800 sm:p-6">
      <div className="flex items-center gap-3">
        <Crown className="shrink-0 text-indigo-700" />
        <div className="flex-1">
          <h3 className="text-base font-black">Kepala Divisi Terbaik</h3>
          <p className="text-xs text-indigo-800">
            {season} ·{' '}
            {round ? stages[round.stage] : busy ? 'Memuat…' : 'Belum terhubung'}
          </p>
        </div>
        <button
          className="rounded-xl bg-white p-3"
          disabled={busy}
          aria-label="Muat ulang penilaian"
          onClick={() => send('read')}
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      {round?.winner && (
        <p className="rounded-xl bg-amber-100 p-4 font-bold text-amber-950">
          🏆 {round.winner}
        </p>
      )}
      {(!root || round?.stage !== 'draft') && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {groups.map((title, i) => (
            <div key={title} className="rounded-xl bg-white px-3 py-2">
              <p className="text-xs text-slate-600">{title}</p>
              <strong className="text-lg text-indigo-800">
                {rubric
                  .slice(limits[i], limits[i + 1])
                  .reduce((sum, item) => sum + item.weight, 0)}
                %
              </strong>
            </div>
          ))}
        </div>
      )}
      <details className={card}>
        <summary className="cursor-pointer font-bold">
          Lihat metode penilaian
        </summary>
        {groups.map((g, i) => (
          <div key={g}>
            <strong>{g}</strong>
            {rubric.slice(limits[i], limits[i + 1]).map((r, j) => (
              <div key={j} className="flex justify-between gap-3">
                <span>{r.label}</span>
                <span>{r.weight}%</span>
              </div>
            ))}
          </div>
        ))}
        <p>
          Setiap indikator penilai memakai rata-rata bintang ÷ 5 × bobot. Nilai
          kosong tidak dihitung. Skor dan catatan pribadi tidak ditampilkan
          kepada Kadiv.
        </p>
        <p>
          Realisasi, ketepatan waktu dan laporan dibagi target program.
          Kehadiran anggota dan Kadiv dihitung terpisah dari presensi
          terverifikasi dibagi kesempatan hadir pada {round?.sessions || ''}{' '}
          agenda wajib pilihan periode ini.
        </p>
        <p>
          Setiap Kadiv perlu penilaian minimal 80% anggota divisinya dan seluruh
          BPH. Nilai seri dibandingkan berdasarkan kinerja, penilaian anggota,
          BPH, lalu keaktifan pribadi. Jika masih sama, BPH bermusyawarah.
        </p>
      </details>
      {root && round && <Changes round={round} />}
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {practice && round?.organizer && round.stage === 'open' && (
          <button
            type="button"
            className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 font-semibold text-amber-950"
            onClick={() => {
              if (
                confirm(
                  'Lengkapi semua penilaian latihan yang kosong dengan skor 4?',
                )
              )
                void send('fill');
            }}
          >
            Isi contoh nilai yang belum masuk
          </button>
        )}
        {round &&
          root &&
          (round.stage === 'draft' ? (
            <Setup key={round.revision} round={round} send={send} />
          ) : (
            <Progress round={round} send={send} />
          ))}
        {round &&
          (!round.root || (management && round.organizer)) &&
          round.stage === 'open' &&
          (round.heads?.length ? (
            round.heads.map((h) => (
              <AwardBallot
                key={h.person}
                head={h}
                expanded={round.kind !== 'admin'}
                criteria={
                  round.kind === 'admin'
                    ? rubric.slice(4, 10)
                    : rubric.slice(10, 15)
                }
                send={send}
              />
            ))
          ) : (
            <p>Tidak ada Kadiv yang dapat dinilai oleh akun ini.</p>
          ))}
        {round && !root && round.stage === 'closed' && (
          <p>Penilaian selesai. Menunggu pengumuman resmi.</p>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-800">
          {error}
        </p>
      )}
    </section>
  );
}
