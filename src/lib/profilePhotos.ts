import type { SupabaseClient } from '@supabase/supabase-js';

export type PhotoRow = {
  id: string;
  npm?: string | null;
  nim?: string | null;
  avatar_url: string | null;
  revision?: string | null;
};

export type PhotoIdentity = {
  id?: string;
  user_id?: string;
  npm?: string | null;
  nim?: string | null;
};

function numbers(row: PhotoIdentity) {
  return [...new Set([row.npm, row.nim].map(n => String(n ?? '').replace(/[\s.-]/g, '')).filter(Boolean))];
}

export function photoDirectory(rows: PhotoRow[]) {
  const ids = new Map(rows.map(row => [row.id, row]));
  const numbersToIds = new Map<string, string | null>();
  for (const row of ids.values()) {
    for (const number of numbers(row)) {
      numbersToIds.set(number, numbersToIds.has(number) ? null : row.id);
    }
  }
  return (person?: PhotoIdentity): string | null => {
    if (!person) return null;
    const direct = ids.get(person.user_id || person.id || '');
    const keys = numbers(person);
    // Seed roster IDs can be synthetic. Conflicting numbers must never
    // resolve by picking the first match, even when one matches the ID.
    if (keys.length > 1) return null;
    const match = numbersToIds.get(keys[0]);
    if (match === null || (direct && match && direct.id !== match)) return null;
    const row = direct ?? (match ? ids.get(match) : undefined);
    if (!row) return null;
    const registered = numbers(row);
    if (registered.length > 1 || (keys.length && registered.length && registered[0] !== keys[0])) return null;
    return row.avatar_url || null;
  };
}

export async function saveProfilePhoto(client: SupabaseClient, id: string, photo: string | null) {
  const account = await client.auth.getUser();
  if (account.error || !id || account.data.user?.id !== id) {
    throw new Error('Sesi tidak sesuai dengan profil. Silakan masuk kembali.');
  }
  if (photo !== null && !photo.startsWith('data:image/jpeg;base64,')) {
    throw new Error('Foto tidak dapat diproses. Pilih gambar lain.');
  }
  const { data, error } = await client.from('profiles')
    .update({ avatar_url: photo }).eq('id', id)
    .select('id,npm,nim,avatar_url').single();
  if (error || data?.id !== id || data.avatar_url !== photo) {
    throw new Error('Perubahan foto belum terkonfirmasi di Supabase. Periksa koneksi dan akses profil.');
  }
  return data as PhotoRow;
}

// Keep the old directory only in memory. An absent ID or null revision
// explicitly invalidates a photo after deletion or a permission change.
export async function loadProfilePhotos(client: SupabaseClient, previous: PhotoRow[]): Promise<PhotoRow[]> {
  const cached = new Map(previous.map(row => [row.id, row]));
  const known = Object.fromEntries(previous.filter(row => row.revision && row.avatar_url)
    .map(row => [row.id, row.revision]));
  const { data, error } = await client.rpc('profile_photo_directory', { known });
  if (error) {
    // During a rolling deployment, respect profiles RLS. Never use the
    // evaluation view as a way to retrieve restricted photos.
    if (error.code !== 'PGRST202') throw error;
    const profiles = await client.from('profiles').select('id,npm,nim,avatar_url');
    if (profiles.error) throw profiles.error;
    return profiles.data;
  }
  return (data as PhotoRow[]).map(row => {
    const old = cached.get(row.id);
    if (row.revision && row.revision === old?.revision && !row.avatar_url) {
      return { ...row, avatar_url: old.avatar_url };
    }
    return row;
  });
}

export function clearLegacyPhotos(storage: Storage) {
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    if (!key) continue;
    if (key.startsWith('simak_avatar_')) {
      storage.removeItem(key);
      continue;
    }
    if (!['simak_user_session', 'simak_evaluations_overrides', 'simak_leaderboard_cache',
      'simak_whitelist_overrides'].includes(key) && !key.startsWith('simak_eval_') &&
      !key.startsWith('simak_profile_extra_')) continue;
    try {
      const raw = storage.getItem(key);
      if (!raw || !/"(avatar_url|avatarUrl)"\s*:/.test(raw)) continue;
      const clean = JSON.parse(raw, (field, value) =>
        field === 'avatar_url' || field === 'avatarUrl' ? undefined : value);
      storage.setItem(key, JSON.stringify(clean));
    } catch {
      // Preserve malformed entries and continue cleaning other keys.
    }
  }
}
