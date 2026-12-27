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
insert into events values(md5('event')::uuid,'Wajib','Wajib',false,'2020-10-01');
insert into events values(md5('delegasi')::uuid,'Delegasi BNSP','Wajib',false,'2020-10-01');
insert into events values(md5('proker')::uuid,'Genpeka','Proker',false,'2020-10-02'),(md5('rutin')::uuid,'Rapat','Rutin',false,'2020-10-03'),(md5('open')::uuid,'Reshuffle','Wajib',true,'2020-10-04');
insert into attendances select id,md5('proker')::uuid,'hadir',true from profiles;
insert into attendances select id,md5('event')::uuid,'hadir',true from profiles;
insert into attendances select id,md5('event')::uuid,'alfa',true from profiles;`);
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
await db.exec(
  readFileSync(
    new URL(
      '../../supabase/migrations/202612270002_member_awards.sql',
      import.meta.url,
    ),
    'utf8',
  ),
);
await db.exec(
  readFileSync(
    new URL(
      '../../supabase/migrations/202612280001_award_bph.sql',
      import.meta.url,
    ),
    'utf8',
  ),
);
for (const table of [
  'rounds',
  'people',
  'ballots',
  'member_rounds',
  'member_people',
  'member_ballots',
]) {
  await db.exec(
    'alter table kadiv_awards.' + table + ' enable row level security',
  );
}
await db.exec('set role authenticated');
async function rpc(id, action = 'read', payload = {}) {
  await db.query("select set_config('test.actor',$1,false)", [ids[id]]);
  return (
    await db.query(
      "select public.kadiv_award('2020/2021',$1,$2::jsonb) result",
      [action, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
const draft = await rpc(0);
async function agenda(id, data) {
  await db.query("select set_config('test.actor',$1,false)", [ids[id]]);
  return (
    await db.query(
      "select public.award_agenda('2020/2021',$1,$2::jsonb) result",
      [data ? 'save' : 'read', JSON.stringify(data || {})],
    )
  ).rows[0].result;
}
await assert.rejects(agenda(1));
const initial = await agenda(0);
assert.deepEqual(
  initial.items.filter((e) => !e.reason).map((e) => e.category),
  ['Rutin', 'Proker', 'Wajib'],
);
const options = { start: initial.start, end: initial.end, version: 0 };
for (const item of initial.items.filter((e) => e.reason))
  await assert.rejects(agenda(3, { ...options, events: [item.id] }));
const savedAgenda = await agenda(3, {
  ...options,
  events: initial.items
    .filter((e) => !e.reason && e.category !== 'Rutin')
    .map((e) => e.id),
});
assert.equal(savedAgenda.events.length, 2);
assert.equal(savedAgenda.hits[ids[4]], 2);
await assert.rejects(agenda(0, { ...options, events: [] }), /berubah/);

assert.deepEqual(
  draft.heads.map((h) => h.members),
  [5, 15],
);
const config = {
  rubric: [15, 10, 5, 5, ...Array(11).fill(5), 10].map((weight) => ({
    label: 'Test',
    weight,
  })),
  agenda: savedAgenda.events,
  agendaVersion: savedAgenda.version,
  attendance: savedAgenda.hits,
  work: { [ids[1]]: [3, 3, 3, 3], [ids[2]]: [9, 9, 9, 9] },
};
assert.equal(draft.organizer, false);
assert.equal((await rpc(3)).organizer, true);
await assert.rejects(rpc(0, 'open', { ...config, revision: 0 }), /BPH aktif/);
await assert.rejects(rpc(4, 'save', { draft: config, revision: 0 }));
const saved = await rpc(0, 'save', { draft: config, revision: 0 });
assert.deepEqual((await rpc(3)).draftData, config);
assert.equal((await rpc(4)).draftData, undefined);
await assert.rejects(
  rpc(3, 'save', { draft: config, revision: 0 }),
  /Data berubah/,
);
await assert.rejects(
  rpc(3, 'open', { ...config, revision: saved.revision, rubric: [] }),
);
await assert.rejects(
  rpc(3, 'open', { ...config, revision: saved.revision, attendance: {} }),
  /Presensi berubah/,
);
assert.equal((await agenda(0)).locked, false);
const opened = await rpc(3, 'open', { ...config, revision: saved.revision });
assert.equal(opened.history.length, 2);
assert.equal((await agenda(3)).locked, true);
await assert.rejects(
  agenda(3, { ...options, version: savedAgenda.version, events: [] }),
  /dikunci/,
);
await assert.rejects(
  rpc(3, 'save', { draft: config, revision: opened.revision }),
);
await assert.rejects(
  rpc(0, 'close', { revision: opened.revision }),
  /BPH aktif/,
);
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
await assert.rejects(rpc(3, 'close', { revision: opened.revision }));
await score(20, 2);
assert.equal((await rpc(4)).heads[0].total, undefined);
await assert.rejects(db.query('select * from kadiv_awards.ballots'));
const result = await rpc(3, 'close', { revision: opened.revision });
assert.deepEqual(
  result.heads.map((h) => [h.minimum, h.total, h.rank]),
  [
    [4, 89, 1],
    [12, 89, 1],
  ],
);
await assert.rejects(score(8, 1));
await assert.rejects(
  rpc(3, 'publish', { revision: result.revision, candidate: ids[1] }),
);
await rpc(3, 'publish', {
  revision: result.revision,
  candidate: ids[2],
  reason: 'Musyawarah BPH',
});
assert.equal((await rpc(4)).winner, 'Test 2 · B');
console.log(
  'PASS',
  result.heads.map((h) => [h.members, h.minimum, h.total, h.rank]),
);
await db.exec(
  "reset role; alter table profiles add column npm text; update profiles set npm=full_name; insert into auth.users values(md5('another')::uuid,'{}'); insert into profiles(id,full_name,role,division) values(md5('another')::uuid,'Extra','admin','BPH')",
);
await db.exec('set role authenticated');
async function active(id, action = 'read', payload = {}) {
  await db.query("select set_config('test.actor',$1,false)", [ids[id]]);
  return (
    await db.query(
      "select public.active_member_award('2020/2021',$1,$2::jsonb) result",
      [action, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
ids.push((await db.query("select md5('another')::uuid id")).rows[0].id);
const members = (await active(0)).members;
assert.equal(members.length, 20);
const payload = {
  agendaVersion: savedAgenda.version,
  revision: 0,
  settings: {
    start: '2020-07-01',
    end: '2021-06-30',
    activityTarget: 5,
    delegationTarget: 3,
    events: savedAgenda.events,
  },
  metrics: Object.fromEntries(members.map((m) => [m.person, [2, 5, 3, 0]])),
};
await assert.rejects(active(1, 'open', payload));
await assert.rejects(active(3, 'open', { ...payload, metrics: {} }));
await assert.rejects(active(0, 'open', payload), /BPH aktif/);
await assert.rejects(
  active(3, 'open', {
    ...payload,
    settings: { ...payload.settings, events: [] },
  }),
  /bersama/,
);
await assert.rejects(
  active(3, 'open', {
    ...payload,
    metrics: { ...payload.metrics, [ids[4]]: [1, 5, 3, 0] },
  }),
  /Presensi berubah/,
);
const draftMember = await active(3, 'save', {
  draft: payload.settings,
  revision: 0,
});
assert.deepEqual((await active(24)).draftData, payload.settings);
const openedMember = await active(24, 'open', {
  ...payload,
  revision: draftMember.revision,
});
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
await assert.rejects(active(3, 'close', { revision: openedMember.revision }));
for (let i = 4; i <= 23; i++) {
  await ballot(3, i, 3);
  await ballot(24, i, 5);
  await ballot(i <= 8 ? 1 : 2, i, i <= 5 ? 5 : 3);
}
await assert.rejects(ballot(3, 4, 4));
await assert.rejects(db.query('select * from kadiv_awards.member_ballots'));
assert.equal((await active(3)).members[0].total, undefined);
await assert.rejects(db.query('select * from kadiv_awards.changes'));
const report = await active(3, 'close', { revision: openedMember.revision });
assert.deepEqual(report.members[0].parts, [30, 25, 15, 27]);
assert.deepEqual(
  report.members.slice(0, 3).map((m) => m.rank),
  [1, 1, 3],
);
await assert.rejects(
  active(3, 'publish', { revision: report.revision, candidate: ids[7] }),
);
await assert.rejects(
  active(3, 'publish', { revision: report.revision, candidate: ids[4] }),
);
await active(3, 'publish', {
  revision: report.revision,
  candidate: ids[4],
  reason: 'Musyawarah pengurus',
});
assert.equal((await active(8)).winner, 'Test 4 · A');
console.log('PASS 70:30, BPH/Kadiv 50:50, permissions, ties and publication');
// Reverse order using a separate test season, with one selected Proker.
await db.query("select set_config('test.actor',$1,false)", [ids[3]]);
async function second(fn, action, data) {
  return (
    await db.query(
      'select public.' + fn + "('2019/2020',$1,$2::jsonb) result",
      [action, JSON.stringify(data)],
    )
  ).rows[0].result;
}
const one = await second('award_agenda', 'save', {
  ...options,
  events: [initial.items.find((e) => e.category === 'Proker').id],
});
await second('active_member_award', 'open', {
  revision: 0,
  agendaVersion: one.version,
  settings: { ...payload.settings, events: one.events },
  metrics: Object.fromEntries(members.map((m) => [m.person, [1, 5, 3, 0]])),
});
assert.equal((await second('award_agenda', 'read', {})).locked, true);
await assert.rejects(
  second('kadiv_award', 'open', {
    ...config,
    revision: 0,
    agendaVersion: one.version,
  }),
  /bersama/,
);
const secondRound = await second('kadiv_award', 'open', {
  ...config,
  revision: 0,
  agendaVersion: one.version,
  agenda: one.events,
  attendance: one.hits,
});
assert.equal(secondRound.sessions, 1);
console.log('PASS shared agenda in both opening orders');
await db.close();
