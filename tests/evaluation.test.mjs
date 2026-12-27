import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEvaluationTotals, mergeServerAttendance, resolveAttendance } from '../src/lib/evaluationCalc.ts';

const events = ['Agenda', 'Agenda', 'Rapat', 'Rapat', 'Reshuffle', 'Kelas', 'Seminar']
  .map((title, i) => ({ id: String(i), title, points: 100 }));
const rows = events.map(ev => ({ event_id: ev.id, event_title: ev.title, status: 'hadir', verified: true }));

test('7 verified activities including repeated titles and a duplicate scan', () => {
  const totals = computeEvaluationTotals(events, [...rows, rows[0]]);
  assert.equal(totals.total_hadir, 7);
  assert.equal(totals.attendance_percentage, 100);
  assert.equal(totals.total_points, 700);
});

test('pending scans do not count and verified duplicates win', () => {
  const pending = rows.map((row, i) => ({ ...row, verified: i < 5 }));
  const totals = computeEvaluationTotals(events, pending);
  assert.equal(totals.total_hadir, 5);
  assert.equal(totals.attendance_percentage, 71);
  assert.equal(computeEvaluationTotals(events.slice(0, 6), pending).attendance_percentage, 83);
  assert.equal(resolveAttendance(events, [...pending, rows[5]]).uniqueByEvent.get('5').verified, true);
});

test('ambiguous or partial titles cannot grant attendance', () => {
  const old = ['Agenda', 'Reshuffle Kepengurusan', 'Kelas'].map(event_title =>
    ({ ...rows[0], event_id: 'old', event_title }));
  assert.deepEqual([...resolveAttendance(events, old).uniqueByEvent.keys()], ['5']);
});

test('server verification supersedes a stale cached record', () => {
  const local = { ...rows[0], id: 'scan', verified: false };
  const merged = mergeServerAttendance([local], [{ ...local, verified: true }]);
  assert.equal(merged.length, 1);
  assert.equal(computeEvaluationTotals(events, merged).total_hadir, 1);
});

import { mergeAgenda } from '../src/lib/agenda.ts';
import { readFileSync } from 'node:fs';
import handler from '../api/events.ts';

test('BPH and member see the same six events after lock and legacy cache updates', () => {
  const official = JSON.parse(readFileSync(new URL('../public/events-cloud.json', import.meta.url)));
  const fake = { id: 'ghost', title: 'Agenda', category: 'Rutin', points: 100, qr_token: '', event_date: '2026-12-25T12:18:00Z' };
  const bph = mergeAgenda([], official, {}, []);
  const id = official[0].id;
  const member = mergeAgenda([], [fake, ...official], {
    ghost: fake, unknown: { id: 'unknown', is_active: true }, [id]: { id, is_active: false }
  }, official.slice(1));
  assert.equal(bph.length, 6);
  assert.deepEqual(member.map(ev => ev.id), bph.map(ev => ev.id));
  assert.equal(member.find(ev => ev.id === id).is_active, false);
  const scans = official.map(ev => ({ event_id: ev.id, status: 'hadir', verified: true }));
  const totals = computeEvaluationTotals(member, scans);
  assert.equal(totals.total_hadir, 6);
  assert.equal(totals.attendance_percentage, 100);
  assert.equal(computeEvaluationTotals(member, scans.slice(1)).attendance_percentage, 83);
});

test('API rejects an incomplete save and never creates an event from a lock', async () => {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { return body; } };
  const req = { method: 'POST', body: { action: 'save', event: { id: 'ghost', is_active: false } } };
  await handler(req, res);
  assert.equal(res.code, 400);
  await handler({ method: 'POST', body: { action: 'toggleLock', eventId: 'ghost', nextStatus: false } }, res);
  assert.deepEqual(await handler({ method: 'GET' }, res), []);
});
