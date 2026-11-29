import { Division, Role } from '../types/database';
import { EXCEL_EVENT_MATRIX } from './excelEventMatrix';

export interface SeedMember {
  user_id: string;
  npm: string;
  nim: string;
  email: string;
  full_name: string;
  study_program: string;
  semester: number;
  gender: 'L' | 'P';
  penerimaan: number;
  division: Division;
  role: Role;
  jabatan: string;
  is_claimed: boolean;
  // Rekap 3 Pilar Resmi Template BPH
  seluruh_hadir: number;
  seluruh_izin: number;
  seluruh_sakit: number;
  delegasi_count: number;
  keaktifan_count: number;
}

function makeEmail(name: string, npm: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 20);
  return `${slug || npm}@genbi-unma.ac.id`;
}

type RawBphRow = [
  number, // no
  string, // full_name
  string, // study_program
  string, // npm
  number, // semester
  'L' | 'P', // gender
  number, // penerimaan
  number, // seluruh_hadir
  number, // seluruh_izin
  number, // seluruh_sakit
  number, // delegasi_count
  number // keaktifan_count
];

const RAW_BPH_60: RawBphRow[] = [
  [1, 'Fitri Indriyani', 'Pendidikan Matematika', '2323101002', 7, 'P', 3, 2, 0, 0, 1, 4],
  [2, 'Isma Nurhasanah', 'Pendidikan Matematika', '2423101001', 5, 'P', 3, 2, 0, 0, 2, 5],
  [3, 'Laura Kristina', 'Manajemen', '2305101175', 7, 'P', 3, 2, 0, 0, 1, 5],
  [4, 'Azalya Ayunda Lestari', 'Ilmu Komunikasi', '2318101013', 7, 'P', 3, 1, 1, 0, 2, 5],
  [5, 'Rusmar Dian Wahyudi', 'Ilmu Komunikasi', '2318101025', 7, 'L', 3, 2, 0, 0, 2, 5],
  [6, 'Ade Tiana Cahyani', 'Manajemen', '2405101096', 5, 'P', 3, 2, 0, 0, 3, 5],
  [7, 'Arsela Karista', 'Ilmu Hukum', '2421101019', 5, 'P', 3, 2, 0, 0, 1, 5],
  [8, 'Salsa Aulia Inayah', 'Akuntansi', '2406101029', 5, 'P', 3, 2, 0, 0, 2, 5],
  [9, 'Amanda Nabilah Azkyannisa', 'Akuntansi', '2406101018', 5, 'P', 3, 2, 0, 0, 3, 5],
  [10, 'Fajar Ichsan Priatna', 'Ilmu Komunikasi', '2318101040', 7, 'L', 3, 2, 0, 0, 3, 5],
  [11, 'Dwi Cantika Agustina', 'Manajemen', '2405101013', 5, 'P', 3, 2, 0, 0, 2, 5],
  [12, 'Anisa Nurul Hidayah', 'Manajemen', '2405101011', 5, 'P', 3, 2, 0, 0, 2, 5],
  [13, 'Dela Anjani', 'Akuntansi', '2306101054', 7, 'P', 3, 2, 0, 0, 3, 5],
  [14, 'Mida Mersita', 'Manajemen', '2305101104', 7, 'P', 3, 2, 0, 0, 1, 5],
  [15, 'Tia Rismatun Nafilah', 'Akuntansi', '2306101047', 7, 'P', 3, 2, 0, 0, 2, 5],
  [16, 'Lia Febrianty', 'Ilmu Komunikasi', '2418101015', 5, 'P', 3, 2, 0, 0, 2, 5],
  [17, 'Afi Muammar Khalis', 'Ilmu Komunikasi', '2418101004', 5, 'L', 3, 2, 0, 0, 3, 5],
  [18, 'Rahma Auliya', 'Ilmu Komunikasi', '2418101027', 5, 'P', 3, 2, 0, 0, 3, 5],
  [19, 'Putri Reni Ramadhani', 'Ilmu Komunikasi', '2418101009', 5, 'P', 3, 2, 0, 0, 3, 5],
  [20, 'Sofia Fadilah', 'Ilmu Komunikasi', '2418101014', 5, 'P', 3, 2, 0, 0, 3, 5],
  [21, 'Melinda Citra Pratiwi', 'Manajemen', '2405101049', 5, 'P', 3, 2, 0, 0, 3, 5],
  [22, 'Ayu Rama Danti', 'Manajemen', '2305101082', 7, 'P', 3, 2, 0, 0, 1, 5],
  [23, 'Nurul Jahra Aprilia', 'Ilmu Komunikasi', '2418101025', 5, 'P', 3, 2, 0, 0, 2, 5],
  [24, 'Winda Sri Rahayu', 'Manajemen', '2305101050', 7, 'P', 3, 2, 0, 0, 1, 5],
  [25, 'Gina Olivia Apriani', 'Manajemen', '2405101041', 5, 'P', 2, 2, 0, 0, 2, 5],
  [26, 'Rionaldo Sapriansah', 'Ilmu Komunikasi', '2318101002', 7, 'L', 2, 1, 1, 0, 0, 4],
  [27, 'Nendi Nurdiana', 'Administrasi Publik', '2301101011', 7, 'L', 3, 1, 1, 0, 1, 4],
  [28, 'Muhamad Agung Aprizal', 'Manajemen', '2405101088', 5, 'L', 2, 2, 0, 0, 2, 5],
  [29, 'Salwa Fatimah Natasya Nadilla', 'Ilmu Hukum', '2421101013', 5, 'P', 2, 2, 0, 0, 2, 5],
  [30, 'Galan Firzatullah', 'Ilmu Komunikasi', '2318101001', 7, 'L', 2, 2, 0, 0, 3, 5],
  [31, 'Putri Nurazahrah', 'Ilmu Komunikasi', '2318101024', 7, 'P', 2, 2, 0, 0, 1, 5],
  [32, 'Fahmi Algipari', 'Ilmu Hukum', '2321101020', 7, 'L', 2, 2, 0, 0, 1, 5],
  [33, 'Dhea Rasya Amelia', 'Manajemen', '2405101092', 5, 'P', 2, 2, 0, 0, 2, 5],
  [34, 'Muhamad Al Pariz', 'Ilmu Komunikasi', '2418101028', 5, 'L', 2, 2, 0, 0, 2, 5],
  [35, "Mar'Atus Solihah", 'Ilmu Komunikasi', '2318101011', 7, 'P', 2, 2, 0, 0, 1, 5],
  [36, 'Aida Fitri Ramadhani', 'Manajemen', '2305101155', 7, 'P', 2, 2, 0, 0, 1, 4],
  [37, 'Salman Alfarisy', 'Ilmu Komunikasi', '2318101007', 7, 'L', 2, 2, 0, 0, 2, 4],
  [38, 'Agis Ramadan', 'Administrasi Publik', '2301101008', 7, 'L', 2, 2, 0, 0, 1, 4],
  [39, 'Rizky Gustiawan Herdiansyah', 'Ilmu Komunikasi', '2318101010', 7, 'L', 2, 1, 0, 0, 2, 3],
  [40, 'Diah Putri Andita', 'Manajemen', '2405101063', 5, 'P', 2, 2, 0, 0, 2, 5],
  [41, 'Marsha Siti Fadilah', 'Agribisnis', '2408101013', 5, 'P', 2, 2, 0, 0, 2, 5],
  [42, 'Tasya Nur Anggraeni Putri', 'Agribisnis', '2408101011', 5, 'P', 2, 1, 0, 0, 2, 5],
  [43, 'Stevani Raina Deco Shand', 'Manajemen', '2405101054', 5, 'P', 2, 1, 0, 0, 2, 4],
  [44, 'Sofi Rahmawidi Sesar', 'Ilmu Komunikasi', '2418101023', 5, 'P', 2, 1, 0, 1, 2, 5],
  [45, 'Ayesthy Mashia Ramadhani', 'Akuntansi', '2306101021', 7, 'P', 2, 2, 0, 0, 1, 5],
  [46, 'Adelia Mira Kusmawandani', 'Agribisnis', '2408101005', 5, 'P', 2, 2, 0, 0, 2, 5],
  [47, 'Nazwa Patihah Agustian Nugraha', 'Manajemen', '2305101065', 7, 'P', 2, 2, 0, 0, 2, 5],
  [48, 'Reva Aulya Safana', 'Ilmu Komunikasi', '2418101005', 5, 'P', 2, 2, 0, 0, 3, 4],
  [49, 'Daniel Lubis', 'Manajemen', '2305101102', 7, 'L', 2, 2, 0, 0, 1, 5],
  [50, 'Anita Liya', 'Ilmu Komunikasi', '2318101051', 7, 'P', 2, 2, 0, 0, 2, 4],
  [51, 'Rd Zaidan Akmal Fadhluloh', 'Ilmu Komunikasi', '2418101033', 5, 'L', 1, 2, 0, 0, 3, 4],
  [52, 'Zelia Nurohmah Putri', 'Ilmu Hukum', '2521101017', 3, 'P', 1, 2, 0, 0, 3, 5],
  [53, 'Nur Irwanto', 'Ilmu Komunikasi', '2418101006', 5, 'L', 1, 2, 0, 0, 3, 5],
  [54, 'Anna Miftakhul Khoiriah', 'Informatika', '2414101019', 5, 'P', 1, 2, 0, 0, 3, 5],
  [55, 'Tina Padilah Suryani', 'Manajemen', '2405101098', 5, 'P', 1, 2, 0, 0, 3, 5],
  [56, 'Muhamad Anugrah Aidil Akbar', 'Informatika', '2414101039', 5, 'L', 1, 2, 0, 0, 3, 4],
  [57, 'Rama Nurul Huda', 'Informatika', '2414101033', 5, 'L', 1, 2, 0, 0, 3, 4],
  [58, 'Muhamad Fahmi', 'Informatika', '2414101058', 5, 'L', 1, 1, 0, 0, 3, 5],
  [59, 'Pangki Deswa Rayhandi', 'Informatika', '2414101078', 5, 'L', 1, 2, 0, 0, 2, 5],
  [60, 'Nayla Suci Rahmawati', 'Akuntansi', '2406101032', 5, 'P', 1, 2, 0, 0, 3, 5],
];

export const DEFAULT_ROSTER_60: SeedMember[] = RAW_BPH_60.map(
  ([no, full_name, study_program, npm, semester, gender, penerimaan, seluruh_hadir, seluruh_izin, seluruh_sakit, delegasi_count, keaktifan_count]) => {
    const isKetua = npm === '2405101088';
    const user_id = isKetua
      ? 'a1111111-1111-1111-1111-111111111111'
      : npm === '2414101058'
      ? 'c3333333-3333-3333-3333-333333333333'
      : `genbi-member-${String(no).padStart(2, '0')}`;

    return {
      user_id,
      npm,
      nim: npm,
      email: isKetua ? 'admin@genbi-unma.ac.id' : makeEmail(full_name, npm),
      full_name,
      study_program,
      semester,
      gender,
      penerimaan,
      division: isKetua ? 'BPH' : 'Belum Ada Divisi',
      role: isKetua ? 'admin' : 'member',
      jabatan: isKetua ? 'Ketua' : 'Anggota',
      is_claimed: true,
      seluruh_hadir,
      seluruh_izin,
      seluruh_sakit,
      delegasi_count,
      keaktifan_count,
    };
  }
);

export const SEEDED_SELURUH_EVENTS = [
  { id: 'evt-genpeka-2026', title: 'Genpeka Vol 2 Tajur', points: 100, date: '2026-11-21T06:55:00.000Z' },
  { id: 'evt-mubes-2026', title: 'MUBES (Musyawarah Besar GenBI UNMA)', points: 100, date: '2026-11-26T06:55:00.000Z' },
];

export const SEEDED_DELEGASI_EVENTS = [
  { id: 'evt-del-bnsp-2026', title: 'Delegasi Sertifikasi BNSP', points: 100, date: '2026-11-04T06:55:00.000Z' },
  { id: 'evt-del-hiv-2026', title: 'Delegasi Talkshow HIV/AIDS', points: 100, date: '2026-11-05T06:55:00.000Z' },
  { id: 'evt-del-tot-2026', title: 'Delegasi Training of Trainer (TOT)', points: 100, date: '2026-11-23T06:55:00.000Z' },
];

export const SEEDED_KEAKTIFAN_SESSIONS = [
  { id: 'bph-nilai-seed-1', title: 'Rapat Online Awal', points: 100, date: '2026-07-10T12:00:00.000Z' },
  { id: 'bph-nilai-seed-2', title: 'Keaktifan Grup WA (Sesi 1)', points: 100, date: '2026-09-10T12:00:00.000Z' },
  { id: 'bph-nilai-seed-3', title: 'Keaktifan Grup WA (Sesi 2)', points: 100, date: '2026-10-15T12:00:00.000Z' },
  { id: 'bph-nilai-seed-4', title: 'Rapat Online Evaluasi', points: 100, date: '2026-10-28T12:00:00.000Z' },
  { id: 'bph-nilai-seed-5', title: 'Road To Sertifikasi BNSP', points: 100, date: '2026-10-30T12:00:00.000Z' },
];

export interface SeededAttendanceRecord {
  id: string;
  user_id: string;
  npm: string;
  nim: string;
  full_name: string;
  division: string;
  event_id: string;
  event_title: string;
  event_points: number;
  status: 'hadir' | 'izin' | 'sakit' | 'alfa' | 'delegasi';
  verified: boolean;
  scanned_at: string;
}

export const DEFAULT_SEEDED_ATTENDANCES_60: SeededAttendanceRecord[] = (() => {
  const records: SeededAttendanceRecord[] = [];
  for (const m of DEFAULT_ROSTER_60) {
    const matrix = EXCEL_EVENT_MATRIX[m.npm];

    // 1. Blok Kegiatan SELURUH (Genpeka Vol 2 Tajur & MUBES) - persis sesuai sel Excel
    const seluruhStatuses: Array<'hadir' | 'izin' | 'sakit' | null> = matrix?.s
      ? matrix.s
      : (() => {
          const arr: Array<'hadir' | 'izin' | 'sakit' | null> = [null, null];
          let idx = 0;
          for (let i = 0; i < m.seluruh_hadir && idx < 2; i++, idx++) arr[idx] = 'hadir';
          for (let i = 0; i < m.seluruh_izin && idx < 2; i++, idx++) arr[idx] = 'izin';
          for (let i = 0; i < m.seluruh_sakit && idx < 2; i++, idx++) arr[idx] = 'sakit';
          return arr;
        })();

    seluruhStatuses.forEach((st, evIdx) => {
      if (!st || !SEEDED_SELURUH_EVENTS[evIdx]) return;
      const ev = SEEDED_SELURUH_EVENTS[evIdx];
      records.push({
        id: `seed-sel-${m.npm}-${evIdx + 1}`,
        user_id: m.user_id,
        npm: m.npm,
        nim: m.nim,
        full_name: m.full_name,
        division: m.division,
        event_id: ev.id,
        event_title: ev.title,
        event_points: st === 'hadir' ? 100 : 30,
        status: st,
        verified: true,
        scanned_at: ev.date,
      });
    });

    // 2. Blok DELEGASI (BNSP, Talkshow HIV/AIDS, TOT) - persis sesuai sel Excel
    SEEDED_DELEGASI_EVENTS.forEach((del, dIdx) => {
      const attended = matrix?.d ? Boolean(matrix.d[dIdx]) : dIdx < m.delegasi_count;
      if (!attended) return;
      records.push({
        id: `seed-del-${m.npm}-${dIdx + 1}`,
        user_id: m.user_id,
        npm: m.npm,
        nim: m.nim,
        full_name: m.full_name,
        division: m.division,
        event_id: del.id,
        event_title: del.title,
        event_points: 100,
        status: 'delegasi',
        verified: true,
        scanned_at: del.date,
      });
    });

    // 3. Blok KEAKTIFAN (Grup WA / Rapat Online / Pembekalan) - persis sesuai sel Excel
    SEEDED_KEAKTIFAN_SESSIONS.forEach((kea, kIdx) => {
      const attended = matrix?.k ? Boolean(matrix.k[kIdx]) : kIdx < m.keaktifan_count;
      if (!attended) return;
      records.push({
        id: `${kea.id}-${m.npm}`,
        user_id: m.user_id,
        npm: m.npm,
        nim: m.nim,
        full_name: m.full_name,
        division: m.division,
        event_id: `${kea.id}-${m.npm}`,
        event_title: kea.title,
        event_points: 100,
        status: 'hadir',
        verified: true,
        scanned_at: kea.date,
      });
    });
  }
  return records;
})();

export function computeEvaluationPredicate(
  totalPoints: number,
  attendancePercentage: number
): 'Sangat Aktif' | 'Aktif' | 'Perlu Pembinaan' {
  if (totalPoints >= 850 && attendancePercentage >= 75) return 'Sangat Aktif';
  if (totalPoints >= 600 || attendancePercentage >= 50) return 'Aktif';
  return 'Perlu Pembinaan';
}

export const DEFAULT_EVALUATIONS_60 = DEFAULT_ROSTER_60.map((m) => {
  const total_points =
    (m.seluruh_hadir + m.delegasi_count + m.keaktifan_count) * 100 +
    (m.seluruh_izin + m.seluruh_sakit) * 30;
  const total_hadir = m.seluruh_hadir;
  const total_izin = m.seluruh_izin;
  const total_sakit = m.seluruh_sakit;
  const attendance_percentage = Math.min(
    100,
    Math.round((m.seluruh_hadir / Math.max(1, SEEDED_SELURUH_EVENTS.length)) * 100)
  );
  const predicate = computeEvaluationPredicate(total_points, attendance_percentage);

  return {
    user_id: m.user_id,
    npm: m.npm,
    nim: m.nim,
    email: m.email,
    full_name: m.full_name,
    division: m.division,
    role: m.role,
    jabatan: m.jabatan,
    study_program: m.study_program,
    semester: m.semester,
    gender: m.gender,
    penerimaan: m.penerimaan,
    avatar_url: null,
    total_points,
    total_hadir,
    total_izin,
    total_sakit,
    total_alfa: 0,
    seluruh_hadir: m.seluruh_hadir,
    delegasi_count: m.delegasi_count,
    keaktifan_count: m.keaktifan_count,
    attendance_percentage,
    predicate,
  };
}).sort((a, b) => b.total_points - a.total_points);
