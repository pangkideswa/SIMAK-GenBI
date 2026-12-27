import { supabase } from './supabase';
import { DEFAULT_SEEDED_ATTENDANCES_60 } from './defaultRoster';
import { filterDeletedAttendances } from './eventSync';
import { mergeServerAttendance } from './evaluationCalc';
import { normalizeStudentId } from './memberSync';

function readRows(key: string): any[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(rows)) return rows;
  } catch {}
  return [];
}

export async function loadAwardAttendance(
  evaluations: { person: string; npm?: string }[],
) {
  const npmByProfileId = new Map(
    evaluations.map((m) => [m.person, normalizeStudentId(m.npm)]),
  );
  const cached = readRows('simak_all_attendances');
  // Some BPH adjustments exist only in the personal history on this device.
  for (const candidate of evaluations) {
    const npm = normalizeStudentId(candidate.npm);
    for (const key of new Set([candidate.person, npm])) {
      if (!key) continue;
      for (const row of readRows('simak_attendances_' + key)) {
        if (String(row.event_id).startsWith('bph-nilai-')) {
          cached.push({ ...row, user_id: candidate.person, npm });
        }
      }
    }
  }
  const server: any[] = [];
  const pageSize = 500;
  for (let start = 0; ; start += pageSize) {
    const query = supabase
      .from('attendances')
      .select('id,user_id,event_id,status,verified,scanned_at,proof_url');

    const { data, error } = await query
      .order('id')
      .range(start, start + pageSize - 1);
    if (error || !data) {
      throw new Error(
        'Riwayat server belum lengkap. Coba lagi sebelum mengunci nilai.',
      );
    }
    server.push(...data);
    if (data.length < pageSize) break;
  }
  const enrich = (row: any) =>
    npmByProfileId.has(row.user_id)
      ? { ...row, npm: npmByProfileId.get(row.user_id) }
      : row;
  const rows = mergeServerAttendance(cached.map(enrich), server.map(enrich));
  const existing = new Set(
    rows.map(
      (a) =>
        normalizeStudentId(a.npm || a.nim || a.member_npm) + '::' + a.event_id,
    ),
  );
  const ids = new Set(rows.map((a) => a.id));
  const seeds = DEFAULT_SEEDED_ATTENDANCES_60.filter(
    (a) => !ids.has(a.id) && !existing.has(a.npm + '::' + a.event_id),
  );
  return filterDeletedAttendances([...rows, ...seeds]);
}
