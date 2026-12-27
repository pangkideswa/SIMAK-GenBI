import { computeEvaluationPredicate } from './evaluationRules.ts';
import type { EvaluationPredicate } from '../types/database';
import type { PointSettings } from './pointSettings';

export const EVALUATION_LEGACY_EVENT_IDS = new Set([
  'e1111111-1111-1111-1111-111111111111',
  'e2222222-2222-2222-2222-222222222222',
  'e3333333-3333-3333-3333-333333333333',
  'e4444444-4444-4444-4444-444444444444',
]);

export const EVALUATION_BONUS_TEST_CUTOFF = '2026-11-30T07:00:00';

export interface EvaluationTotals {
  total_points: number;
  total_hadir: number;
  total_izin: number;
  total_sakit: number;
  total_alfa: number;
  seluruh_hadir: number;
  delegasi_count: number;
  keaktifan_count: number;
  attendance_percentage: number;
  predicate: EvaluationPredicate;
}

export function normalizeEvaluationEvent(ev: any): any {
  if (ev?.id === 'evt-genpeka-2026') {
    return {
      ...ev,
      title: 'Genpeka Vol 2 Tajur',
      points: Number(ev.points) < 50 ? 100 : Number(ev.points || 100),
      location_name: ev.location_name || 'Desa Tajur',
    };
  }
  return ev;
}

export function isEvaluationEvent(ev: any): boolean {
  if (!ev) return false;
  if (ev.category === 'mubes-system' || EVALUATION_LEGACY_EVENT_IDS.has(ev.id)) return false;
  if (ev.qr_token === 'GENBI-ZCZRB9') return false;
  if (
    String(ev.title || '').trim().toUpperCase() === 'GENPEKA' &&
    Number(ev.points || 0) < 50
  ) {
    return false;
  }
  return true;
}

export function filterEvaluationEvents(events: any[]): any[] {
  const seenIds = new Set<string>();
  const byToken = new Map<string, number>();
  const result: any[] = [];

  for (const raw of events || []) {
    const ev = normalizeEvaluationEvent(raw);
    if (!isEvaluationEvent(ev)) continue;
    const id = String(ev.id || '').trim();
    const token = String(ev.qr_token || '').trim().toUpperCase();
    if (id && seenIds.has(id)) continue;
    // Keep scan IDs when an import and the database share a QR token.
    const index = token ? byToken.get(token) : undefined;
    if (index !== undefined) {
      if (id) {
        const current = result[index];
        result[index] = { ...current, attendanceAliases: [...(current.attendanceAliases || []), id] };
        seenIds.add(id);
      }
      continue;
    }
    if (id) seenIds.add(id);
    if (token) byToken.set(token, result.length);
    result.push(ev);
  }
  return result;
}

function isLegacyBonusTestRecord(att: any): boolean {
  const eventId = String(att?.event_id || '');
  if (!eventId.startsWith('bph-nilai-')) return false;
  if (eventId.startsWith('bph-nilai-seed-')) return false;
  if (String(att?.id || '').startsWith('seed-')) return false;
  return String(att?.scanned_at || '') < EVALUATION_BONUS_TEST_CUTOFF;
}

function attendanceScore(att: any): number {
  const verifiedBonus = att?.verified ? 1_000_000_000_000_000 : 0;
  const timestamp = Date.parse(String(att?.scanned_at || '')) || 0;
  return verifiedBonus + timestamp;
}

export function isUserEvaluationAttendance(att: any): boolean {
  if (!att || !att.event_id) return false;
  if (EVALUATION_LEGACY_EVENT_IDS.has(String(att.event_id))) return false;
  if (isLegacyBonusTestRecord(att)) return false;
  return true;
}

export function mergeServerAttendance(local: any[], server: any[]) {
  const rows = new Map(local.map(row => [row.id, row]));
  for (const row of server) {
    if (!isUserEvaluationAttendance(row)) continue;
    rows.set(row.id, { ...rows.get(row.id), ...row });
  }
  return Array.from(rows.values());
}

export function indexEvaluationEvents(eventsInput: any[]) {
  const events = filterEvaluationEvents(eventsInput);
  const eventMap = new Map<string, any>(events.map((ev) => [ev.id, ev]));
  const aliases = new Map<string, any>();
  for (const event of events) {
    for (const id of event.attendanceAliases ?? []) aliases.set(id, event);
  }
  // Only use a legacy title when it identifies exactly one event.
  const eventByTitleMap = new Map<string, any>();
  for (const ev of events) {
    const title = String(ev.title || '').trim().toLowerCase();
    if (title) eventByTitleMap.set(title, eventByTitleMap.has(title) ? null : ev);
  }
  const matchEvent = (eventId: string, eventTitle?: string) =>
      eventMap.get(eventId) || aliases.get(eventId) ||
      (/^del-(bnsp|hiv|tot)-2026$/.test(eventId) && eventMap.get('evt-' + eventId)) ||
      (eventTitle
        ? eventByTitleMap.get(String(eventTitle).trim().toLowerCase())
        : undefined);
  return { events, eventMap, matchEvent };
}

export function resolveAttendance(eventsInput: any[], attendancesInput: any[]) {
  const { events, eventMap, matchEvent } = indexEvaluationEvents(eventsInput);
  const uniqueByEvent = new Map<string, any>();
  const uniqueBonus = new Map<string, any>();

  for (const att of attendancesInput || []) {
    if (!isUserEvaluationAttendance(att)) continue;
    const eventId = String(att.event_id);

    if (eventId.startsWith('bph-nilai-')) {
      const bonusKey = String(att.id || eventId);
      const prevBonus = uniqueBonus.get(bonusKey);
      if (!prevBonus || attendanceScore(att) > attendanceScore(prevBonus)) {
        uniqueBonus.set(bonusKey, att);
      }
      continue;
    }

    const matchedEv = matchEvent(eventId, att.event_title);
    if (!matchedEv && att.status !== 'delegasi') continue;

    const dedupKey = matchedEv?.id || eventId;
    const prev = uniqueByEvent.get(dedupKey);
    if (!prev || attendanceScore(att) > attendanceScore(prev)) {
      uniqueByEvent.set(dedupKey, att);
    }
  }

  return { events, eventMap, uniqueByEvent, uniqueBonus };
}

/**
 * Satu-satunya rumus resmi evaluasi anggota:
 * - Agenda non-sistem yang valid menjadi penyebut persentase kehadiran.
 * - Presensi hadir/delegasi/izin/sakit/alfa dihitung sekali per agenda (dedup).
 * - Poin hadir/delegasi selalu mengikuti bobot agenda terbaru (bukan snapshot lama).
 * - Poin izin/sakit selalu mengikuti pengaturan global terbaru.
 */
export function computeEvaluationTotals(
  eventsInput: any[],
  attendancesInput: any[],
  settings?: Partial<PointSettings>
): EvaluationTotals {
  const { events, eventMap, uniqueByEvent, uniqueBonus } = resolveAttendance(eventsInput, attendancesInput);
  const izinSakitPoints = Number(settings?.izinSakitPoints ?? 30);
  const defaultEventPoints = Number(settings?.defaultEventPoints ?? 100);
  const delegasiPoints = Number(settings?.delegasiPoints ?? 100);

  let seluruhHadir = 0;
  let totalIzin = 0;
  let totalSakit = 0;
  let totalDelegasi = 0;
  let totalAlfa = 0;
  let totalKeaktifan = 0;
  let totalPoints = 0;

  uniqueByEvent.forEach((att, eventKey) => {
    if (att.status === 'alfa') {
      totalAlfa += 1;
      return;
    }
    if (!att.verified) return;

    const matchedEv = eventMap.get(eventKey);

    if (att.status === 'izin') {
      totalIzin += 1;
      totalPoints += izinSakitPoints;
    } else if (att.status === 'sakit') {
      totalSakit += 1;
      totalPoints += izinSakitPoints;
    } else if (att.status === 'delegasi') {
      totalDelegasi += 1;
      const eventPts = Number(matchedEv?.points);
      const snapshotPts = Number(att.event_points);
      const pts = Number.isFinite(eventPts) && eventPts > 0
        ? eventPts
        : Number.isFinite(snapshotPts) && snapshotPts > 0
        ? snapshotPts
        : delegasiPoints;
      totalPoints += pts;
    } else if (att.status === 'hadir') {
      seluruhHadir += 1;
      const eventPts = Number(matchedEv?.points);
      const snapshotPts = Number(att.event_points);
      const pts = Number.isFinite(eventPts) && eventPts > 0
        ? eventPts
        : Number.isFinite(snapshotPts) && snapshotPts > 0
        ? snapshotPts
        : defaultEventPoints;
      totalPoints += pts;
    }
  });

  uniqueBonus.forEach((bonus) => {
    totalKeaktifan += 1;
    const bonusPts = Number(bonus.event_points ?? 100);
    totalPoints += Number.isFinite(bonusPts) ? bonusPts : 0;
  });

  totalPoints = Math.max(0, totalPoints);
  const totalHadir = seluruhHadir + totalDelegasi;
  const attendancePercentage =
    events.length > 0
      ? Math.min(100, Math.round((totalHadir / Math.max(1, events.length)) * 100))
      : 0;
  const predicate = computeEvaluationPredicate(totalPoints, attendancePercentage);

  return {
    total_points: totalPoints,
    total_hadir: totalHadir,
    total_izin: totalIzin,
    total_sakit: totalSakit,
    total_alfa: totalAlfa,
    seluruh_hadir: seluruhHadir,
    delegasi_count: totalDelegasi,
    keaktifan_count: totalKeaktifan,
    attendance_percentage: attendancePercentage,
    predicate,
  };
}
