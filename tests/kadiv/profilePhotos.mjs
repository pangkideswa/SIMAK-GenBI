import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const read = path => readFileSync(new URL('../../supabase/' + path, import.meta.url), 'utf8');
const schema = read('schema.sql');
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql as $$select md5(current_setting('test.actor'))::uuid$$;
  create function public.is_simak_admin() returns boolean language sql as $$select current_setting('test.actor')='admin'$$;
  create table profiles(id uuid, npm text, nim text, email text, full_name text, division text, role text, is_activated boolean, avatar_url text);
  insert into profiles select md5(n)::uuid,n,n,null,n,'A',n,n!='inactive','photo-'||n
    from unnest(array['member','kadiv','admin','inactive']) n;
  create table events(id uuid, is_active boolean, points integer);
  create table attendances(id uuid,user_id uuid,event_id uuid,status text, verified boolean);
  ${schema.slice(schema.indexOf('CREATE VIEW public.member_evaluations'),schema.indexOf('CROSS JOIN event_counts ec;') + 'CROSS JOIN event_counts ec;'.length)}
  grant select on member_evaluations to authenticated, anon;
`);
const sql = read('migrations/202612290001_profile_photos.sql');
await db.exec(sql);
await db.exec(sql);
const photos = async () => (await db.query('select * from profile_photo_directory()')).rows;
await db.exec("set role anon; set test.actor='unknown';");
await assert.rejects(photos(), {code:'42501'});
await assert.rejects(db.query('select avatar_url from member_evaluations'), {code:'42501'});
await db.exec('set role authenticated');
assert.equal((await photos()).length,0);
await db.exec("set test.actor='member'");
await db.query('select user_id,npm,total_points from member_evaluations');
for (const column of ['avatar_url','email']) {
  await assert.rejects(db.query('select '+column+' from member_evaluations'), {code:'42501'});
}
const rows = await photos();
assert.equal(rows.length,3);
assert.ok(rows.every(row => row.avatar_url && row.npm !== 'inactive'));
const known = JSON.stringify(Object.fromEntries(rows.map(row=>[row.id,row.revision])));
const refresh = async () => (await db.query('select * from profile_photo_directory($1)',[known])).rows;
assert.ok((await refresh()).every(r=>r.avatar_url===null));
await db.exec("reset role; update profiles set avatar_url='new' where npm='kadiv'; update profiles set avatar_url=null where npm='member'; set role authenticated;");
const changed = await refresh();
assert.deepEqual(changed.map(r=>r.avatar_url).filter(Boolean),['new']);
assert.equal(changed.find(r=>r.npm==='member').revision,null);
await db.exec("set test.actor='admin'");
assert.equal((await photos()).length,4);
await db.close();
console.log('PASS photo permissions, incremental sync and removal');
