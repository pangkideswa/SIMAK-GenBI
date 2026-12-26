import type { EvaluationPredicate } from '../types/database';

export function computeEvaluationPredicate(points: number, attendancePercentage: number): EvaluationPredicate {
  if (points >= 850 && attendancePercentage >= 75) return 'Sangat Aktif';
  if (points >= 600 || attendancePercentage >= 50) return 'Aktif';
  return 'Perlu Pembinaan';
}

export function evaluationPredicateTier(predicate?: string | null): number {
  if (predicate === 'Sangat Aktif') return 4;
  if (predicate === 'Aktif') return 3;
  if (predicate === 'Perlu Pembinaan') return 2;
  if (predicate === 'Anggota Baru') return 1;
  return 0;
}

export function compareEvaluationRanking(a: any, b: any): number {
  const pointsDiff = Number(b?.total_points || 0) - Number(a?.total_points || 0);
  if (pointsDiff !== 0) return pointsDiff;

  const tierDiff =
    evaluationPredicateTier(b?.predicate) - evaluationPredicateTier(a?.predicate);
  if (tierDiff !== 0) return tierDiff;

  const pctDiff =
    Number(b?.attendance_percentage || 0) - Number(a?.attendance_percentage || 0);
  if (pctDiff !== 0) return pctDiff;

  const activeCount = (m: any) =>
    Number(m?.seluruh_hadir ?? m?.total_hadir ?? 0) +
    Number(m?.delegasi_count ?? 0) +
    Number(m?.keaktifan_count ?? 0);
  const activeDiff = activeCount(b) - activeCount(a);
  if (activeDiff !== 0) return activeDiff;

  return String(a?.full_name || '').localeCompare(String(b?.full_name || ''), 'id');
}

export function evaluationRank(points: number, members: readonly { total_points: number }[]): number {
  return 1 + members.filter((member) => member.total_points > points).length;
}
