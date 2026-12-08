import type { EvaluationPredicate } from '../types/database';

export function computeEvaluationPredicate(points: number, attendancePercentage: number): EvaluationPredicate {
  if (points >= 850 && attendancePercentage >= 75) return 'Sangat Aktif';
  if (points >= 600 || attendancePercentage >= 50) return 'Aktif';
  return 'Perlu Pembinaan';
}

export function evaluationRank(points: number, members: readonly { total_points: number }[]): number {
  return 1 + members.filter((member) => member.total_points > points).length;
}
