import test from 'node:test';
import assert from 'node:assert/strict';
import { clearLegacyPhotos, loadProfilePhotos, photoDirectory, saveProfilePhoto } from '../src/lib/profilePhotos.ts';

const photo = 'data:image/jpeg;base64,/9j/';
const profile = { id: 'a', npm: '2414101078', avatar_url: photo };

test('profile photos match exact identities across rosters without name exclusions', () => {
  const lookup = photoDirectory([profile, { id: 'b', nim: '123', avatar_url: 'https://example.org/b.jpg' }]);
  assert.equal(lookup({ user_id: 'a' }), photo);
  assert.equal(lookup({ id: 'roster', nim: '2414 101078', full_name: 'Pangki' }), photo);
  assert.equal(lookup({ npm: '123' }), 'https://example.org/b.jpg');
  assert.equal(lookup({ npm: '2414' }), null);
  assert.equal(lookup({ id: 'a', npm: '123' }), null);
  assert.equal(lookup({ npm: profile.npm, nim: '123' }), null);
  assert.equal(lookup({ full_name: 'Pangki' }), null);
  assert.equal(photoDirectory([profile, { ...profile, id: 'c' }])({ npm: profile.npm }), null);
  assert.equal(photoDirectory([{ ...profile, avatar_url: null }])(profile), null);
});

test('photo writes require own session and exact database confirmation', async () => {
  let result = { data: profile };
  let written;
  const client = {
    auth: { getUser: async () => ({ data: { user: {id:'a'} } }) },
    from(table) { assert.equal(table, 'profiles'); return this; },
    update(value) { written = value; return this; },
    eq(field,id) { assert.deepEqual([field,id], ['id','a']); return this; },
    select() { return this; },
    single() { return result; },
  };
  await assert.rejects(saveProfilePhoto(client, 'other', photo));
  await assert.rejects(saveProfilePhoto(client, 'a', 'blob:local'));
  assert.equal(written, undefined);
  assert.deepEqual(await saveProfilePhoto(client, 'a', photo), profile);
  assert.deepEqual(written, { avatar_url: photo });
  await assert.rejects(saveProfilePhoto(client, 'a', null));
  result = { data: null, error: {message:'RLS'} };
  await assert.rejects(saveProfilePhoto(client, 'a', photo));
  result = { data: {...profile, avatar_url:null} };
  assert.equal((await saveProfilePhoto(client, 'a', null)).avatar_url, null);
  assert.deepEqual(written, { avatar_url: null });
});

test('contradictory numbers cannot be masked by a matching id', () => {
  const lookup = photoDirectory([profile, { ...profile, id:'b', npm:'123' }]);
  assert.equal(lookup({ user_id:'a', npm:profile.npm, nim:'123' }), null);
  assert.equal(lookup({ user_id:'a', npm:profile.npm, nim:'999' }), null);
  assert.equal(photoDirectory([{ ...profile, nim:'123' }])({ id:'a' }), null);
});

test('keep unchanged bytes only for the same visible profile and revision', async () => {
  const old = [{ ...profile, revision:'v1' }];
  let data = [{ ...profile, revision:'v1', avatar_url:null }];
  const client = { rpc: async (name, args) => {
    assert.equal(name, 'profile_photo_directory');
    assert.deepEqual(args.known, {a:'v1'});
    return { data };
  }};
  assert.deepEqual(await loadProfilePhotos(client, old), old);
  data = [{ ...profile, revision:'v2', avatar_url:'new' }];
  assert.equal((await loadProfilePhotos(client, old))[0].avatar_url, 'new');
  data = [{ ...profile, revision:null, avatar_url:null }];
  assert.equal((await loadProfilePhotos(client, old))[0].avatar_url, null);
  data = [];
  assert.deepEqual(await loadProfilePhotos(client, old), []);
  await assert.rejects(loadProfilePhotos({rpc:async () => ({error:{code:'42501'}})}, old), {code:'42501'});
});

test('remove legacy copies without deleting attendance, sessions or unrelated settings', () => {
  const map = new Map([
    ['simak_avatar_a', photo], ['simak_avatar_123', photo],
    ['simak_user_session', JSON.stringify({id:'a', avatarUrl:photo})],
    ['simak_evaluations_overrides', JSON.stringify({a:{avatar_url:photo, total_points:100}})],
    ['simak_leaderboard_cache', JSON.stringify([profile])],
    ['simak_eval_bad','{'], ['other',photo],
  ]);
  const storage = {get length(){return map.size}, key:i=>[...map.keys()][i],
    removeItem:k=>map.delete(k), getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v)};
  clearLegacyPhotos(storage);
  clearLegacyPhotos(storage);
  assert.equal(map.size,5);
  assert.equal(map.get('other'),photo);
  assert.equal(map.get('simak_eval_bad'),'{');
  assert.deepEqual(JSON.parse(map.get('simak_user_session')), {id:'a'});
  assert.deepEqual(JSON.parse(map.get('simak_evaluations_overrides')), {a:{total_points:100}});
  assert.deepEqual(JSON.parse(map.get('simak_leaderboard_cache')), [{id:'a',npm:profile.npm}]);
});
