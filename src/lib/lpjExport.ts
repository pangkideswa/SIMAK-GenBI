import XLSX from 'xlsx-js-style';
import { compareEvaluationRanking, evaluationRank } from './evaluationRules';
import {
  DEFAULT_ROSTER_60,
  DEFAULT_SEEDED_ATTENDANCES_60,
  SEEDED_DELEGASI_EVENTS,
  SEEDED_KEAKTIFAN_SESSIONS,
  SEEDED_SELURUH_EVENTS,
} from './defaultRoster';
import { filterDeletedAttendances } from './eventSync';
import { normalizeStudentId } from './memberSync';
import { supabase } from './supabase';
import { mergeServerAttendance } from './evaluationCalc';
import type { Event as EventType, MemberEvaluation } from '../types/database';

interface ExportLpjParams {
  evaluations: MemberEvaluation[];
  events: EventType[];
  periodLabel?: string;
}

interface EventColMeta {
  id: string;
  title: string;
  date?: string;
}

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatDateMeta(isoDate?: string): { day: string; month: string; dateStr: string } {
  if (!isoDate) return { day: '-', month: '-', dateStr: '-' };
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return { day: '-', month: '-', dateStr: '-' };
  const day = HARI_ID[d.getDay()] || '-';
  const month = BULAN_ID[d.getMonth()] || '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return { day, month, dateStr: `${dd}/${mm}` };
}

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: '404040' } },
  bottom: { style: 'thin', color: { rgb: '404040' } },
  left: { style: 'thin', color: { rgb: '404040' } },
  right: { style: 'thin', color: { rgb: '404040' } },
};

const STYLE_TITLE = {
  font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: '1F2937' } },
  alignment: { horizontal: 'left', vertical: 'center' },
};

const STYLE_HEADER_BLUE = {
  fill: { fgColor: { rgb: '8EA9DB' } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: THIN_BORDER,
};

const STYLE_HEADER_SUB = {
  fill: { fgColor: { rgb: 'B4C6E7' } },
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: THIN_BORDER,
};

const STYLE_HEADER_VERTICAL = {
  fill: { fgColor: { rgb: '8EA9DB' } },
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'bottom', textRotation: 90, wrapText: true },
  border: THIN_BORDER,
};

const STYLE_HEADER_GREEN = {
  fill: { fgColor: { rgb: 'A9D08E' } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_HEADER_TEAL = {
  fill: { fgColor: { rgb: '9BC2E6' } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_CELL_LEFT = {
  font: { name: 'Calibri', sz: 11, color: { rgb: '000000' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_CELL_CENTER = {
  font: { name: 'Calibri', sz: 11, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_CELL_HADIR = {
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '166534' } },
  fill: { fgColor: { rgb: 'F0FDF4' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_CELL_IZIN = {
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '1D4ED8' } },
  fill: { fgColor: { rgb: 'EFF6FF' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_CELL_SAKIT = {
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'B45309' } },
  fill: { fgColor: { rgb: 'FFFBEB' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_CELL_ALFA = {
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'B91C1C' } },
  fill: { fgColor: { rgb: 'FEF2F2' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_TOTAL_TOP = {
  fill: { fgColor: { rgb: '92D050' } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

const STYLE_TOTAL_MID = {
  fill: { fgColor: { rgb: 'C6EFCE' } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '006100' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
};

function setCellStyle(ws: XLSX.WorkSheet, r: number, c: number, style: any) {
  const addr = XLSX.utils.encode_cell({ r, c });
  if (!ws[addr]) {
    ws[addr] = { t: 's', v: '' };
  }
  ws[addr].s = style;
}

function styleRange(ws: XLSX.WorkSheet, r1: number, c1: number, r2: number, c2: number, style: any) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      setCellStyle(ws, r, c, style);
    }
  }
}

function buildMatrixSheet({
  title,
  periodLabel,
  eventCols,
  summaryHeaders,
  rows,
}: {
  title: string;
  periodLabel: string;
  eventCols: EventColMeta[];
  summaryHeaders: string[];
  rows: (string | number)[][];
}): XLSX.WorkSheet {
  const identityHeaders = ['No', 'Nama', 'Prodi', 'NPM', 'Semester', 'Divisi', 'L/P', 'Penerimaan'];
  const totalCols = identityHeaders.length + eventCols.length + summaryHeaders.length;
  const lastColLetter = XLSX.utils.encode_col(totalCols - 1);

  const metas = eventCols.map((ev) => formatDateMeta(ev.date));

  // Baris 1 (r=0): Judul + Periode
  const row0 = [`${title} — GenBI Komisariat UNMA (${periodLabel})`, ...Array(totalCols - 1).fill('')];
  // Baris 2 (r=1): Identitas + Hari
  const row1 = [...identityHeaders, ...metas.map((m) => m.day), ...summaryHeaders];
  // Baris 3 (r=2): Kosong (merged) + Bulan
  const row2 = [...Array(identityHeaders.length).fill(''), ...metas.map((m) => m.month), ...Array(summaryHeaders.length).fill('')];
  // Baris 4 (r=3): Kosong (merged) + Tanggal (DD/MM)
  const row3 = [...Array(identityHeaders.length).fill(''), ...metas.map((m) => m.dateStr), ...Array(summaryHeaders.length).fill('')];
  // Baris 5 (r=4): Kosong (merged) + Nama Kegiatan (teks vertikal)
  const row4 = [...Array(identityHeaders.length).fill(''), ...eventCols.map((ev) => ev.title), ...Array(summaryHeaders.length).fill('')];

  const ws = XLSX.utils.aoa_to_sheet([row0, row1, row2, row3, row4, ...rows]);

  // Merges untuk header bertingkat (Identitas A..H dan Ringkasan di kanan di-merge r=1..4)
  const merges: XLSX.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } }];
  for (let c = 0; c < identityHeaders.length; c++) {
    merges.push({ s: { r: 1, c }, e: { r: 4, c } });
  }
  const summaryStartCol = identityHeaders.length + eventCols.length;
  for (let c = summaryStartCol; c < totalCols; c++) {
    merges.push({ s: { r: 1, c }, e: { r: 4, c } });
  }
  ws['!merges'] = merges;

  // AutoFilter tepat di baris header paling bawah (baris 5 -> r=4) mencakup seluruh data
  const lastDataRow = 5 + rows.length;
  ws['!autofilter'] = { ref: `A5:${lastColLetter}${lastDataRow}` };

  // Lebar kolom
  ws['!cols'] = [
    { wch: 5 },   // No
    { wch: 28 },  // Nama
    { wch: 23 },  // Prodi
    { wch: 14 },  // NPM
    { wch: 10 },  // Semester
    { wch: 22 },  // Divisi
    { wch: 6 },   // L/P
    { wch: 11 },  // Penerimaan
    ...eventCols.map(() => ({ wch: 10 })),
    ...summaryHeaders.map((h) => ({ wch: h === 'KET' ? 15 : 10 })),
  ];

  // Tinggi baris (Baris 5 tinggi untuk nama kegiatan vertikal)
  ws['!rows'] = [
    { hpt: 24 },  // Baris 1: Judul
    { hpt: 20 },  // Baris 2: Hari
    { hpt: 20 },  // Baris 3: Bulan
    { hpt: 20 },  // Baris 4: Tanggal
    { hpt: 110 }, // Baris 5: Nama Kegiatan (vertikal)
    ...rows.map(() => ({ hpt: 20 })),
  ];

  // Terapkan styling
  styleRange(ws, 0, 0, 0, totalCols - 1, STYLE_TITLE);
  styleRange(ws, 1, 0, 4, identityHeaders.length - 1, STYLE_HEADER_BLUE);
  if (eventCols.length > 0) {
    const evStart = identityHeaders.length;
    const evEnd = evStart + eventCols.length - 1;
    styleRange(ws, 1, evStart, 1, evEnd, STYLE_HEADER_BLUE);
    styleRange(ws, 2, evStart, 2, evEnd, STYLE_HEADER_SUB);
    styleRange(ws, 3, evStart, 3, evEnd, STYLE_HEADER_SUB);
    styleRange(ws, 4, evStart, 4, evEnd, STYLE_HEADER_VERTICAL);
  }
  styleRange(ws, 1, summaryStartCol, 4, totalCols - 1, STYLE_HEADER_BLUE);

  // Styling baris data
  for (let i = 0; i < rows.length; i++) {
    const r = 5 + i;
    const rowVals = rows[i];
    for (let c = 0; c < totalCols; c++) {
      const val = String(rowVals[c] ?? '').toUpperCase();
      if (c === 1 || c === 2 || c === 5) {
        setCellStyle(ws, r, c, STYLE_CELL_LEFT);
      } else if (c >= identityHeaders.length && c < summaryStartCol) {
        if (val === 'HADIR') setCellStyle(ws, r, c, STYLE_CELL_HADIR);
        else if (val === 'IZIN') setCellStyle(ws, r, c, STYLE_CELL_IZIN);
        else if (val === 'SAKIT') setCellStyle(ws, r, c, STYLE_CELL_SAKIT);
        else if (val === 'ALFA') setCellStyle(ws, r, c, STYLE_CELL_ALFA);
        else setCellStyle(ws, r, c, STYLE_CELL_CENTER);
      } else {
        setCellStyle(ws, r, c, STYLE_CELL_CENTER);
      }
    }
  }

  return ws;
}

/**
 * Ekspor Laporan Pertanggungjawaban (LPJ) BPH ke format Excel (.xlsx) 4 Sheet
 * Persis mengikuti struktur template resmi BPH dengan header Hari/Bulan/Tanggal,
 * warna tabel, border, teks vertikal, dan AutoFilter:
 * 1. KEAKTIFAN
 * 2. DELEGASI
 * 3. SELURUH
 * 4. RANKING
 */
export async function exportLpjExcelWorkbook({
  evaluations,
  events,
  periodLabel = 'Semester Berjalan',
}: ExportLpjParams): Promise<string> {
  // Kumpulkan seluruh catatan presensi terpadu (Cloud/Local + Seeded Excel)
  let allAttendances: any[] = [];
  try {
    const rawAll = localStorage.getItem('simak_all_attendances');
    if (rawAll) allAttendances = filterDeletedAttendances(JSON.parse(rawAll));
  } catch {}
    try {
    const [{ data: supaAtts }, { data: profs }] = await Promise.all([
      supabase.from('attendances').select('id, user_id, event_id, status, verified, scanned_at'),
      supabase.from('profiles').select('id, npm, nim'),
    ]);
    if (supaAtts?.length) {
      const npmByProfileId = new Map<string, string>();
      for (const p of (profs || []) as any[]) {
        const pNpm = normalizeStudentId(p.npm || p.nim);
        if (p.id && pNpm) npmByProfileId.set(p.id, pNpm);
      }
      const enriched = (supaAtts as any[]).map((a) => ({
        ...a,
        npm: npmByProfileId.get(a.user_id) || a.npm,
      }));
      allAttendances = mergeServerAttendance(allAttendances, enriched);
    }
  } catch {}

  for (const sa of DEFAULT_SEEDED_ATTENDANCES_60) {
    const exists = allAttendances.some(
      (la) =>
        la.id === sa.id ||
        (la.event_id === sa.event_id &&
          (la.user_id === sa.user_id ||
            normalizeStudentId(la.npm || la.nim || la.member_npm) === sa.npm))
    );
    if (!exists) allAttendances.push(sa);
  }
  allAttendances = filterDeletedAttendances(allAttendances);

  // Urutan baku 1..60 sesuai SK/Excel untuk sheet KEAKTIFAN, DELEGASI, SELURUH
  const rosterOrderMap = new Map(DEFAULT_ROSTER_60.map((m, idx) => [m.npm, idx]));
  const orderedByRoster = [...evaluations].sort((a, b) => {
    const aNpm = normalizeStudentId(a.npm || a.nim);
    const bNpm = normalizeStudentId(b.npm || b.nim);
    const aIdx = rosterOrderMap.has(aNpm) ? rosterOrderMap.get(aNpm)! : 9999;
    const bIdx = rosterOrderMap.has(bNpm) ? rosterOrderMap.get(bNpm)! : 9999;
    return aIdx - bIdx;
  });

  // Ranking descending untuk sheet RANKING & kolom RANK
  const rankedList = [...evaluations].sort(compareEvaluationRanking);
  const rankByNpm = new Map(
    rankedList.map((m) => [normalizeStudentId(m.npm || m.nim), evaluationRank(m.total_points, rankedList)])
  );

  // Daftar event per pilar beserta tanggalnya
  const delegasiIds = new Set(SEEDED_DELEGASI_EVENTS.map((d) => d.id));
    const extraSeluruhEvents = events.filter(
    (ev) =>
      !delegasiIds.has(ev.id) &&
      !SEEDED_SELURUH_EVENTS.some((s) => s.id === ev.id) &&
      !/genpeka|mubes/i.test(ev.title) &&
      !ev.title.toLowerCase().startsWith('delegasi ')
  );
  const seluruhColumns: EventColMeta[] = [
    ...SEEDED_SELURUH_EVENTS.map((s) => ({
      id: s.id,
      title: s.title === 'MUBES (Musyawarah Besar GenBI UNMA)' ? 'MUBES' : s.title,
      date: s.date,
    })),
    ...extraSeluruhEvents.map((e) => ({ id: e.id, title: e.title, date: e.event_date })),
  ];

     const extraDelegasiEvents = events.filter(
    (ev) =>
      !delegasiIds.has(ev.id) &&
      !SEEDED_DELEGASI_EVENTS.some(
        (d) =>
          d.title.replace(/^delegasi\s+/i, '').trim().toLowerCase() ===
          ev.title.replace(/^delegasi\s+/i, '').trim().toLowerCase()
      ) &&
      !/genpeka|mubes|reshuffle/i.test(ev.title) &&
      (ev.title.toLowerCase().startsWith('delegasi ') ||
        String((ev as any).category || (ev as any).pillar || (ev as any).type || '')
          .toLowerCase()
          .includes('delegasi'))
  );
  const delegasiColumns: EventColMeta[] = [
    ...SEEDED_DELEGASI_EVENTS.map((d) => ({
      id: d.id,
      title: d.title.replace(/^Delegasi\s+/i, ''),
      date: d.date,
    })),
    ...extraDelegasiEvents.map((e) => ({ id: e.id, title: e.title, date: e.event_date })),
  ];

  const keaktifanColumns: EventColMeta[] = [
    ...SEEDED_KEAKTIFAN_SESSIONS.map((k) => ({ id: k.id, title: k.title, date: k.date })),
    { id: 'extra-nilai', title: 'Tambahan (+Nilai)', date: new Date().toISOString() },
  ];

  // Helper ambil semua presensi milik satu anggota
  const getMemberAtts = (m: MemberEvaluation) => {
    const cleanNpm = normalizeStudentId(m.npm || m.nim);
    return allAttendances.filter(
      (a) =>
        a.user_id === m.user_id ||
        (cleanNpm && normalizeStudentId(a.npm || a.nim || a.member_npm) === cleanNpm)
    );
  };

  const getMemberMeta = (m: MemberEvaluation) => {
    const cleanNpm = normalizeStudentId(m.npm || m.nim);
    const seed = DEFAULT_ROSTER_60.find((r) => r.npm === cleanNpm);
    return {
      npm: cleanNpm || m.npm || '-',
      name: m.full_name,
      prodi: m.study_program || seed?.study_program || '-',
      semester: m.semester ?? seed?.semester ?? '-',
      division: m.division === 'Belum Ada Divisi' ? '' : m.division,
      divisionFull: m.division,
      gender: m.gender || seed?.gender || '-',
      penerimaan: m.penerimaan ?? seed?.penerimaan ?? '-',
      rank: rankByNpm.get(cleanNpm) ?? '-',
    };
  };

  // =========================================================
  // SHEET 1: KEAKTIFAN
  // =========================================================
  const keaktifanRows = orderedByRoster.map((m, idx) => {
    const meta = getMemberMeta(m);
    const userAtts = getMemberAtts(m);
    const bonusAtts = userAtts.filter((a) => String(a.event_id || '').startsWith('bph-nilai-'));
    const sessionFlags = SEEDED_KEAKTIFAN_SESSIONS.map((ks) => {
      const hit = bonusAtts.some(
        (b) =>
          String(b.event_id || '').startsWith(ks.id) ||
          String(b.event_title || '').trim().toLowerCase() === ks.title.trim().toLowerCase()
      );
      return hit ? 'HADIR' : '';
    });
    const extraBonusCount = bonusAtts.filter(
      (b) => !SEEDED_KEAKTIFAN_SESSIONS.some((ks) => String(b.event_id || '').startsWith(ks.id))
    ).length;
    const totalKeaktifan = m.keaktifan_count ?? bonusAtts.length;

    return [
      idx + 1,
      meta.name,
      meta.prodi,
      meta.npm,
      meta.semester,
      meta.division,
      meta.gender,
      meta.penerimaan,
      ...sessionFlags,
      extraBonusCount > 0 ? `${extraBonusCount}x` : '',
      totalKeaktifan,
      meta.rank,
      m.predicate,
    ];
  });
  const wsKeaktifan = buildMatrixSheet({
    title: 'REKAP KEAKTIFAN ANGGOTA',
    periodLabel,
    eventCols: keaktifanColumns,
    summaryHeaders: ['TOTAL', 'RANK', 'KET'],
    rows: keaktifanRows,
  });

  // =========================================================
  // SHEET 2: DELEGASI
  // =========================================================
  const delegasiRows = orderedByRoster.map((m, idx) => {
    const meta = getMemberMeta(m);
    const userAtts = getMemberAtts(m);
    const flags = delegasiColumns.map((col) => {
      const hit = userAtts.find(
        (a) =>
          (a.event_id === col.id ||
            String(a.event_title || '').toLowerCase().includes(col.title.toLowerCase())) &&
          a.verified !== false &&
          (a.status === 'delegasi' || a.status === 'hadir')
      );
      return hit ? 'HADIR' : '';
    });
    const totalDelegasi = m.delegasi_count ?? flags.filter(Boolean).length;
    return [
      idx + 1,
      meta.name,
      meta.prodi,
      meta.npm,
      meta.semester,
      meta.division,
      meta.gender,
      meta.penerimaan,
      ...flags,
      totalDelegasi,
      0,
      0,
      meta.rank,
      m.predicate,
    ];
  });
  const wsDelegasi = buildMatrixSheet({
    title: 'REKAP DELEGASI EKSTERNAL / BI',
    periodLabel,
    eventCols: delegasiColumns,
    summaryHeaders: ['HADIR', 'IZIN', 'SAKIT', 'RANK', 'KET'],
    rows: delegasiRows,
  });

  // =========================================================
  // SHEET 3: SELURUH
  // =========================================================
  const seluruhRows = orderedByRoster.map((m, idx) => {
    const meta = getMemberMeta(m);
    const userAtts = getMemberAtts(m);
    const statuses = seluruhColumns.map((col) => {
      const hit = userAtts.find(
        (a) =>
          a.event_id === col.id ||
          String(a.event_title || '').trim().toLowerCase() === col.title.trim().toLowerCase()
      );
      if (!hit || hit.verified === false) return '';
      if (hit.status === 'hadir') return 'HADIR';
      if (hit.status === 'izin') return 'IZIN';
      if (hit.status === 'sakit') return 'SAKIT';
      if (hit.status === 'alfa') return 'ALFA';
      return '';
    });
    return [
      idx + 1,
      meta.name,
      meta.prodi,
      meta.npm,
      meta.semester,
      meta.division,
      meta.gender,
      meta.penerimaan,
      ...statuses,
      m.seluruh_hadir ?? m.total_hadir ?? 0,
      m.total_izin ?? 0,
      m.total_sakit ?? 0,
      meta.rank,
      m.predicate,
    ];
  });
  const wsSeluruh = buildMatrixSheet({
    title: 'REKAP KEGIATAN SELURUH ANGGOTA',
    periodLabel,
    eventCols: seluruhColumns,
    summaryHeaders: ['HADIR', 'IZIN', 'SAKIT', 'RANK', 'KET'],
    rows: seluruhRows,
  });

  // =========================================================
  // SHEET 4: RANKING (Persis Template BPH + AutoFilter + Highlight)
  // =========================================================
  const rankingGroupRow = [
    `LAPORAN KEAKTIFAN GENBI UNMA (${periodLabel})`,
    '', '', '', '', '', '', '',
    'SELURUH', '', '',
    'DELEGASI',
    'KEAKTIFAN',
    '', '', '',
  ];
  const rankingHeader = [
    'NO',
    'NAMA',
    'PRODI',
    'NPM',
    'SEMESTER',
    'DIVISI',
    'L/P',
    'PENERIMAAN',
    'HADIR',
    'IZIN',
    'SAKIT',
    'DELEGASI',
    'KEAKTIFAN',
    'TOTAL',
    'RANK',
    'KET',
  ];
  const rankingRows = rankedList.map((m, idx) => {
    const meta = getMemberMeta(m);
    return [
      idx + 1,
      meta.name,
      meta.prodi,
      meta.npm,
      meta.semester,
      meta.divisionFull,
      meta.gender,
      meta.penerimaan,
      m.seluruh_hadir ?? m.total_hadir ?? 0,
      m.total_izin ?? 0,
      m.total_sakit ?? 0,
      m.delegasi_count ?? 0,
      m.keaktifan_count ?? 0,
      m.total_points,
      meta.rank,
      m.predicate,
    ];
  });
  const wsRanking = XLSX.utils.aoa_to_sheet([
    rankingGroupRow,
    rankingHeader,
    ...rankingRows,
  ]);

  wsRanking['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
    { s: { r: 0, c: 8 }, e: { r: 0, c: 10 } },
  ];
  wsRanking['!autofilter'] = { ref: `A2:P${2 + rankingRows.length}` };
  wsRanking['!cols'] = [
    { wch: 5 },  { wch: 28 }, { wch: 23 }, { wch: 14 }, { wch: 11 }, { wch: 24 }, { wch: 6 }, { wch: 13 },
    { wch: 9 },  { wch: 8 },  { wch: 8 },  { wch: 11 }, { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 15 },
  ];
  wsRanking['!rows'] = [
    { hpt: 22 },
    { hpt: 26 },
    ...rankingRows.map(() => ({ hpt: 20 })),
  ];

  // Styling header RANKING
  styleRange(wsRanking, 0, 0, 0, 7, STYLE_TITLE);
  styleRange(wsRanking, 0, 8, 0, 10, STYLE_HEADER_BLUE);
  setCellStyle(wsRanking, 0, 11, STYLE_HEADER_GREEN);
  setCellStyle(wsRanking, 0, 12, STYLE_HEADER_TEAL);
  styleRange(wsRanking, 1, 0, 1, 15, STYLE_HEADER_BLUE);

  // Styling data RANKING
  for (let i = 0; i < rankingRows.length; i++) {
    const r = 2 + i;
    const totalPts = Number(rankingRows[i][13] ?? 0);
    for (let c = 0; c < 16; c++) {
      if (c === 1 || c === 2 || c === 5) {
        setCellStyle(wsRanking, r, c, STYLE_CELL_LEFT);
      } else if (c === 13) {
        if (totalPts >= 1000) setCellStyle(wsRanking, r, c, STYLE_TOTAL_TOP);
        else if (totalPts >= 700) setCellStyle(wsRanking, r, c, STYLE_TOTAL_MID);
        else setCellStyle(wsRanking, r, c, STYLE_CELL_CENTER);
      } else {
        setCellStyle(wsRanking, r, c, STYLE_CELL_CENTER);
      }
    }
  }

  // Susun Workbook 4 Sheet persis urutan Excel BPH
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsKeaktifan, 'KEAKTIFAN');
  XLSX.utils.book_append_sheet(wb, wsDelegasi, 'DELEGASI');
  XLSX.utils.book_append_sheet(wb, wsSeluruh, 'SELURUH');
  XLSX.utils.book_append_sheet(wb, wsRanking, 'RANKING');

  const fileName = `LPJ_KEAKTIFAN_GENBI_UNMA_BI_${new Date().toISOString().split('T')[0]}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export interface ExportUserRow {
  npm: string;
  fullName: string;
  study_program?: string;
  semester?: number | string;
  gender?: string;
  penerimaan?: number | string;
  division?: string;
  jabatan?: string;
  role?: string;
  email?: string;
  isClaimed?: boolean;
}

/**
 * Ekspor Daftar Pengguna & Hak Akses dari Panel Super Admin ke file Excel (.xlsx) terformat rapi
 */
export function exportUsersDirectoryToExcel(users: ExportUserRow[]): string {
  const wb = XLSX.utils.book_new();
  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const rows: any[][] = [
    ['DAFTAR ANGGOTA & HAK AKSES SIMAK GENBI KOMISARIAT UNMA', '', '', '', '', '', '', '', '', '', ''],
    [`Diekspor: ${dateLabel} • Total Data: ${users.length} Pengguna`, '', '', '', '', '', '', '', '', '', ''],
    ['NO', 'NPM', 'NAMA LENGKAP', 'PRODI', 'SEM', 'L/P', 'PEN.', 'DIVISI', 'JABATAN', 'ROLE AKSES', 'STATUS AKUN'],
  ];

  users.forEach((u, idx) => {
    const roleLabel =
      u.role === 'admin' ? 'BPH (Admin)' : u.role === 'kadiv' ? 'Kepala Divisi' : 'Anggota';
    rows.push([
      idx + 1,
      u.npm || '-',
      u.fullName || '-',
      u.study_program || '-',
      u.semester ?? '-',
      u.gender || '-',
      u.penerimaan ?? '-',
      u.division || 'Belum Ada Divisi',
      u.jabatan || 'Anggota',
      roleLabel,
      u.isClaimed ? 'Aktif' : 'Menunggu Aktivasi',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 10 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 10 } },
  ];
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 30 },
    { wch: 24 },
    { wch: 6 },
    { wch: 6 },
    { wch: 6 },
    { wch: 26 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
  ];
  ws['!rows'] = [
    { hpt: 24 },
    { hpt: 18 },
    { hpt: 24 },
    ...users.map(() => ({ hpt: 20 })),
  ];

  setCellStyle(ws, 0, 0, STYLE_TITLE);
  setCellStyle(ws, 1, 0, {
    font: { name: 'Calibri', sz: 10, italic: true, color: { rgb: '475569' } },
    alignment: { horizontal: 'left', vertical: 'center' },
  });
  styleRange(ws, 2, 0, 2, 10, STYLE_HEADER_BLUE);

  for (let i = 0; i < users.length; i++) {
    const r = 3 + i;
    const isActive = Boolean(users[i].isClaimed);
    for (let c = 0; c < 11; c++) {
      if (c === 2 || c === 3 || c === 7 || c === 8) {
        setCellStyle(ws, r, c, {
          font: { name: 'Calibri', sz: 10, color: { rgb: '111827' } },
          alignment: { horizontal: 'left', vertical: 'center' },
          border: THIN_BORDER,
        });
      } else if (c === 10) {
        setCellStyle(ws, r, c, {
          fill: { fgColor: { rgb: isActive ? 'DCFCE7' : 'FEF3C7' } },
          font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: isActive ? '166534' : '92400E' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: THIN_BORDER,
        });
      } else {
        setCellStyle(ws, r, c, {
          font: { name: 'Calibri', sz: 10, color: { rgb: '111827' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: THIN_BORDER,
        });
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, ws, 'DATA PENGGUNA');
  const fileName = `DATA_PENGGUNA_SIMAK_GENBI_${new Date().toISOString().split('T')[0]}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
