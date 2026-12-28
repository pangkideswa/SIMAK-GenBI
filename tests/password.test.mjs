import test from 'node:test';
import assert from 'node:assert/strict';
import { changeAccountPassword } from '../src/lib/authSecurity.ts';

const user = { id: 'member', email: 'member@example.invalid' };
const current = 'current example';
const next = ' new example ';
const session = { user };
const ok = { data: { user, session }, error: null };

function fixture(overrides = {}) {
  const calls = [];
  const auth = Object.fromEntries(['getUser', 'signInWithPassword', 'updateUser'].map(method =>
    [method, async input => {
      calls.push([method, input]);
      if (overrides[method] instanceof Error) throw overrides[method];
      return overrides[method] ?? ok;
    }]
  ));
  return {
    calls,
    change: (old = current, password = next, confirm = password, simulation = false) =>
      changeAccountPassword(auth, user.id, old, password, confirm, simulation),
  };
}

test('invalid inputs and simulated roles never call Supabase', async () => {
  const { change, calls } = fixture();
  for (const args of [[''], [current, '12345'], [current, '      '], [current, current],
    [current, next, 'different'], [current, next, next, true]]) {
    assert.equal((await change(...args)).success, false);
  }
  assert.deepEqual(calls, []);
});

test('only updates the verified account, preserving spaces in passwords', async () => {
  const { change, calls } = fixture();
  assert.equal((await change()).success, true);
  assert.deepEqual(calls, [
    ['getUser', undefined],
    ['signInWithPassword', { email: user.email, password: current }],
    ['updateUser', { password: next, current_password: current }],
  ]);
});

for (const [name, method, response, expected] of [
  ['expired session', 'getUser', {error: {status: 401}}, /Sesi/],
  ['other account', 'getUser', {data: {user: {...user, id: 'other'}}}, /Sesi/],
  ['wrong password', 'signInWithPassword', {error: {code: 'invalid_credentials'}}, /salah/],
  ['rate limit', 'signInWithPassword', {error: {status: 429}}, /percobaan/],
  ['no verified session', 'signInWithPassword', {data: {user}}, /Sesi/],
  ['offline', 'signInWithPassword', new Error('offline'), /koneksi/],
  ['server rejection', 'updateUser', {error: {status: 422, message: 'weak'}}, /ditolak/],
  ['connection lost', 'updateUser', new Error('timeout'), /belum terkonfirmasi/],
  ['empty response', 'updateUser', {data: {user: null}}, /belum terkonfirmasi/],
  ['wrong confirmation', 'updateUser', {data: {user: {id: 'other'}}}, /belum terkonfirmasi/],
]) {
  test(name, async () => {
    const {change, calls} = fixture({[method]: response});
    const result = await change();
    assert.equal(result.success, false);
    assert.match(result.message, expected);
    assert.equal(calls.at(-1)[0], method);
  });
}

test('Supabase SDK sends both password fields through the verified session', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  const calls = [];
  const client = createClient('https://example.invalid', 'mock-key', {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: async (url, init) => {
        const path = new URL(url).pathname;
        calls.push({ path, method: init.method, body: init.body && JSON.parse(init.body) });
        if (path.endsWith('/token')) {
          return Response.json({ access_token: 'test', refresh_token: 'fake', expires_in: 3600, token_type: 'bearer', user });
        }
        return Response.json(user);
      },
    },
  });
  const login = await client.auth.signInWithPassword({ email: user.email, password: current });
  assert.ifError(login.error);
  const result = await changeAccountPassword(client.auth, user.id, current, next, next, false);
  assert.equal(result.success, true);
  assert.deepEqual(calls.slice(1).map(c => [c.method, c.path]), [
    ['GET', '/auth/v1/user'], ['POST', '/auth/v1/token'], ['PUT', '/auth/v1/user'],
  ]);
  assert.equal(calls[2].body.password, current);
  assert.equal(calls[3].body.current_password, current);
  assert.equal(calls[3].body.password, next);
});
