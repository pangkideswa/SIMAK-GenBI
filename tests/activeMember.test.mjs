import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMemberMetrics } from '../src/lib/activeMemberMetrics.ts';
test('award counts delegation once even when labeled Wajib and excludes pending or expired bonuses', () => {
  const date = '2026-12-02T00:00:00Z';
  const agenda = ['Reshuffle', 'Delegasi Festival'].map((title, i) => ({
    title,
    id: String(i),
    category: 'Wajib',
    event_date: date,
  }));
  const bonus = {
    id: 'bonus',
    event_id: 'bph-nilai-1',
    status: 'hadir',
    verified: true,
    scanned_at: date,
  };
  const records = [
    ...agenda.map((e) => ({
      ...bonus,
      event_id: e.id,
      event_title: e.title,
      id: e.id,
    })),
    bonus,
    bonus,
    { ...bonus, id: 'pending', verified: false },
    { ...bonus, id: 'old', scanned_at: '2025-01-01' },
  ];
  assert.deepEqual(
    activeMemberMetrics(
      agenda,
      records,
      new Set(['0', '1']),
      '2026-01-01',
      '2026-12-31',
    ),
    [1, 1, 1, 0],
  );
});
