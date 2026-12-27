import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;
create schema auth; create table auth.users(id uuid,raw_app_meta_data jsonb);
create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select raw_app_meta_data from auth.users where id=auth.uid()$$;
create table public.profiles(id uuid,full_name text,division text,role text);
create table public.events(id uuid,title text,category text,is_active boolean,event_date timestamptz);
create table public.attendances(user_id uuid,event_id uuid,status text,verified boolean);
insert into auth.users select md5(i::text)::uuid,case when i=0 then '{"app_metadata":{"simak_role":"superadmin"}}'::jsonb else '{}'::jsonb end from generate_series(0,23)i;
insert into profiles select md5(i::text)::uuid,'Test '||i,case when i=1 or i between 4 and 8 then 'A' else 'B' end,
case when i<=2 then 'kadiv' when i=3 then 'admin' else 'member' end from generate_series(1,23)i;
insert into events values(md5('event')::uuid,'Wajib','Wajib',false,now()-interval '1 day');
insert into events values(md5('delegasi')::uuid,'Delegasi BNSP','Wajib',false,now()-interval '1 day');
insert into attendances select id,md5('event')::uuid,'hadir',true from profiles;`);
await db.exec(
  readFileSync(
    new URL(
      '../../supabase/migrations/202612270001_kadiv_awards.sql',
      import.meta.url,
    ),
    'utf8',
  ),
);
const ids = (
  await db.query('select md5(i::text)::uuid id from generate_series(0,23)i')
).rows.map((r) => r.id);
await db.exec('set role authenticated');
async function rpc(id, action = 'read', payload = {}) {
  await db.query("select set_config('test.actor',$1,false)", [ids[id]]);
  return (
    await db.query(
      "select public.kadiv_award('2026/2027',$1,$2::jsonb) result",
      [action, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
const draft = await rpc(0);
assert.equal(draft.agenda.length, 1);
assert.deepEqual(
  draft.heads.map((h) => h.members),
  [5, 15],
);
const config = {
  rubric: [15, 10, 5, 5, ...Array(11).fill(5), 10].map((weight) => ({
    label: 'Test',
    weight,
  })),
  agenda: [draft.agenda[0].id],
  work: { [ids[1]]: [3, 3, 3, 3], [ids[2]]: [9, 9, 9, 9] },
};
await assert.rejects(rpc(3, 'open', config));
await assert.rejects(rpc(0, 'open', { ...config, rubric: [] }));
await rpc(0, 'open', config);
await assert.rejects(rpc(0, 'open', config));
const score = (id, candidate, value = 4, reason = '') =>
  rpc(id, 'submit', {
    candidate: ids[candidate],
    scores: Array(id === 3 ? 6 : 5).fill(value),
    reason,
  });
await assert.rejects(score(1, 1));
await assert.rejects(score(4, 2));
await assert.rejects(score(4, 1, 5));
await assert.rejects(score(4, 1, 0));
await score(3, 1);
await score(3, 2);
for (let i = 4; i <= 7; i++) await score(i, 1);
for (let i = 9; i <= 19; i++) await score(i, 2);
await assert.rejects(score(4, 1));
await assert.rejects(rpc(0, 'close'));
await score(20, 2);
assert.equal((await rpc(4)).heads[0].total, undefined);
await assert.rejects(db.query('select * from kadiv_awards.ballots'));
const result = await rpc(0, 'close');
assert.deepEqual(
  result.heads.map((h) => [h.minimum, h.total, h.rank]),
  [
    [4, 89, 1],
    [12, 89, 1],
  ],
);
await assert.rejects(score(8, 1));
await assert.rejects(rpc(0, 'publish', { candidate: ids[1] }));
await rpc(0, 'publish', { candidate: ids[2], reason: 'Musyawarah BPH' });
assert.equal((await rpc(4)).winner, 'Test 2 · B');
console.log(
  'PASS',
  result.heads.map((h) => [h.members, h.minimum, h.total, h.rank]),
);
await db.exec(
  "reset role; alter table profiles add column npm text; update profiles set npm=full_name; insert into auth.users values(md5('another')::uuid,'{}'); insert into profiles(id,full_name,role,division) values(md5('another')::uuid,'Extra','admin','BPH')",
);
await db.exec(
  readFileSync(
    new URL(
      '../../supabase/migrations/202612270002_member_awards.sql',
      import.meta.url,
    ),
    'utf8',
  ),
);
await db.exec('set role authenticated');
async function active(id, action = 'read', payload = {}) {
  await db.query("select set_config('test.actor',$1,false)", [ids[id]]);
  return (
    await db.query(
      "select public.active_member_award('2026/2027',$1,$2::jsonb) result",
      [action, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
ids.push((await db.query("select md5('another')::uuid id")).rows[0].id);
const members = (await active(0)).members;
assert.equal(members.length, 20);
const payload = {
  settings: {
    start: '2026-07-01',
    end: '2027-06-30',
    activityTarget: 5,
    delegationTarget: 3,
    events: ['a', 'b'],
  },
  metrics: Object.fromEntries(members.map((m) => [m.person, [2, 5, 3, 0]])),
};
await assert.rejects(active(1, 'open', payload));
await assert.rejects(active(0, 'open', { ...payload, metrics: {} }));
await active(0, 'open', payload);
assert.equal((await active(1)).members.length, 5);
assert.equal((await active(2)).members.length, 15);
assert.equal((await active(4)).members, null);
const ballot = (who, i, n) =>
  active(who, 'submit', {
    candidate: ids[i],
    scores: Array(6).fill(n),
    reason: 'Contoh kontribusi',
  });
await assert.rejects(ballot(1, 9, 4));
await assert.rejects(ballot(4, 4, 5));
await assert.rejects(active(0, 'close'));
for (let i = 4; i <= 23; i++) {
  await ballot(3, i, 3);
  await ballot(24, i, 5);
  await ballot(i <= 8 ? 1 : 2, i, i <= 5 ? 5 : 3);
}
await assert.rejects(ballot(3, 4, 4));
await assert.rejects(db.query('select * from kadiv_awards.member_ballots'));
assert.equal((await active(3)).members[0].total, undefined);
const report = await active(0, 'close');
assert.deepEqual(report.members[0].parts, [30, 25, 15, 27]);
assert.deepEqual(
  report.members.slice(0, 3).map((m) => m.rank),
  [1, 1, 3],
);
await assert.rejects(active(0, 'publish', { candidate: ids[7] }));
await assert.rejects(active(0, 'publish', { candidate: ids[4] }));
await active(0, 'publish', {
  candidate: ids[4],
  reason: 'Musyawarah pengurus',
});
assert.equal((await active(8)).winner, 'Test 4 · A');
console.log('PASS 70:30, BPH/Kadiv 50:50, permissions, ties and publication');
await db.close();
