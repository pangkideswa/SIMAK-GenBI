import { identityFilter } from './identityFilter';
import { supabase } from './supabase';
import { Division, Role } from '../types/database';
import { broadcastMemberUpdated } from './meshSync';

export interface MemberSyncPayload {
  npm: string;
  nim?: string;
  fullName: string;
  division: Division | string;
  role: Role;
  jabatan?: string;
  study_program?: string;
  semester?: number;
  gender?: 'L' | 'P';
  penerimaan?: number;
}

const WHITELIST_OVERRIDES_KEY = 'simak_whitelist_overrides';
const LEADERBOARD_CACHE_KEY = 'simak_leaderboard_cache';
const EVALUATIONS_OVERRIDES_KEY = 'simak_evaluations_overrides';
const USER_SESSION_KEY = 'simak_user_session';

/**
 * Normalisasi NPM / NIM menjadi string bersih tanpa spasi, titik, atau strip
 */
export function normalizeStudentId(id?: string | number | null): string {
  if (id === null || id === undefined) return '';
  return String(id).replace(/[\s.-]/g, '').trim();
}

/**
 * Sinkronisasi Perubahan Member ke:
 * 1. Supabase (authorized_members, profiles, member_evaluations)
 * 2. LocalStorage (whitelist overrides, evaluations overrides, leaderboard cache, active user session)
 * 3. Window CustomEvent ('simak_member_sync') untuk update state realtime di halaman aktif
 */
export async function syncMemberUpdate(payload: MemberSyncPayload): Promise<{
  success: boolean;
  error?: string;
}> {
  const cleanId = normalizeStudentId(payload.npm || payload.nim);
  if (!cleanId) {
    return { success: false, error: 'NPM / NIM tidak valid.' };
  }

  const updateData: Record<string, any> = {
    full_name: payload.fullName.trim(),
    division: payload.division,
    role: payload.role,
  };
  if (payload.jabatan) {
    updateData.jabatan = payload.jabatan.trim();
  }
  if (payload.study_program !== undefined) {
    updateData.study_program = payload.study_program.trim();
  }
  if (payload.semester !== undefined) {
    updateData.semester = Number(payload.semester);
  }
  if (payload.gender !== undefined) {
    updateData.gender = payload.gender;
  }
  if (payload.penerimaan !== undefined) {
    updateData.penerimaan = Number(payload.penerimaan);
  }

  // 1. Simpan ke Local Whitelist Overrides
  try {
    const raw = localStorage.getItem(WHITELIST_OVERRIDES_KEY);
    const overrides = raw ? JSON.parse(raw) : {};
    overrides[cleanId] = updateData;
    if (payload.nim) {
      overrides[normalizeStudentId(payload.nim)] = updateData;
    }
    localStorage.setItem(WHITELIST_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch (e) {
    console.warn('Gagal menyimpan whitelist overrides:', e);
  }

  // 2. Simpan ke Local Evaluations Overrides agar Leaderboard / Rekap instan berubah
  try {
    const rawEv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
    const evOverrides = rawEv ? JSON.parse(rawEv) : {};
    evOverrides[cleanId] = {
      ...(evOverrides[cleanId] || {}),
      ...updateData,
    };
    if (payload.nim) {
      evOverrides[normalizeStudentId(payload.nim)] = {
        ...(evOverrides[normalizeStudentId(payload.nim)] || {}),
        ...updateData,
      };
    }
    localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(evOverrides));
  } catch (e) {
    console.warn('Gagal update evaluations overrides:', e);
  }

  // 3. Sinkronkan ke Leaderboard Cache
  try {
    const rawLb = localStorage.getItem(LEADERBOARD_CACHE_KEY);
    if (rawLb) {
      const lbList = JSON.parse(rawLb);
      if (Array.isArray(lbList)) {
        const updatedLb = lbList.map((item: any) => {
          const itemNpm = normalizeStudentId(item.npm || item.nim);
          if (itemNpm === cleanId) {
            return {
              ...item,
              ...updateData,
            };
          }
          return item;
        });
        localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(updatedLb));
      }
    }
  } catch (e) {
    console.warn('Gagal update cache leaderboard:', e);
  }

  // 4. Sinkronkan ke Sesi Pengguna Aktif jika akun yang diedit sedang login
  try {
    const rawSession = localStorage.getItem(USER_SESSION_KEY);
    if (rawSession) {
      const session = JSON.parse(rawSession);
      const sessionNpm = normalizeStudentId(session.npm || session.nim);
      if (sessionNpm === cleanId && session.role !== 'superadmin') {
        const updatedSession = {
          ...session,
          fullName: payload.fullName.trim(),
          division: payload.division,
          role: payload.role,
          ...(payload.jabatan ? { jabatan: payload.jabatan.trim() } : {}),
        };
        localStorage.setItem(USER_SESSION_KEY, JSON.stringify(updatedSession));
      }
    }
  } catch (e) {
    console.warn('Gagal update user session cache:', e);
  }

  // 5. Siarkan Custom Event ke seluruh komponen React yang sedang aktif
  try {
    window.dispatchEvent(
      new CustomEvent('simak_member_sync', {
        detail: {
          npm: cleanId,
          ...updateData,
        },
      })
    );
  } catch (e) {
    console.warn('Gagal dispatch custom event:', e);
  }

  // 6. Siarkan ke Realtime WebSocket Mesh agar seluruh perangkat aktif (Desktop & Mobile) tersinkron otomatis
  try {
    await broadcastMemberUpdated({
      npm: cleanId,
      nim: payload.nim || cleanId,
      fullName: payload.fullName.trim(),
      full_name: payload.fullName.trim(),
      division: payload.division,
      role: payload.role,
      jabatan: payload.jabatan?.trim(),
    });
  } catch (e) {
    console.warn('Gagal broadcast member update ke mesh:', e);
  }

  // 7. Simpan ke Supabase Database secara aman
  let dbError: any = null;
  const baseDbData: Record<string, any> = {
    full_name: payload.fullName.trim(),
    division: payload.division,
    role: payload.role,
  };
  const dbDataWithJabatan: Record<string, any> = { ...baseDbData };
  if (payload.jabatan) dbDataWithJabatan.jabatan = payload.jabatan.trim();
  if (payload.study_program !== undefined) dbDataWithJabatan.study_program = payload.study_program.trim();
  if (payload.semester !== undefined) dbDataWithJabatan.semester = Number(payload.semester);
  if (payload.gender !== undefined) dbDataWithJabatan.gender = payload.gender;
  if (payload.penerimaan !== undefined) dbDataWithJabatan.penerimaan = Number(payload.penerimaan);

  const updateTableSafely = async (tableName: string) => {
    const { data: updatedRows, error } = await (supabase.from(tableName) as any)
      .update(dbDataWithJabatan)
      .or(identityFilter(['npm', cleanId], ['nim', cleanId]))
      .select('npm');

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('column') || msg.includes('jabatan') || msg.includes('semester') || msg.includes('penerimaan') || msg.includes('gender') || msg.includes('study_program')) {
        // Fallback bertahap: coba dengan jabatan saja (kolom yang sudah pasti ada), lalu baseDbData
        const coreWithJabatan = payload.jabatan ? { ...baseDbData, jabatan: payload.jabatan.trim() } : baseDbData;
        const { data: retryRows, error: retryErr } = await (supabase.from(tableName) as any)
          .update(coreWithJabatan)
          .or(identityFilter(['npm', cleanId], ['nim', cleanId]))
          .select('npm');
        if (retryErr) {
          await (supabase.from(tableName) as any)
            .update(baseDbData)
            .or(identityFilter(['npm', cleanId], ['nim', cleanId]));
        } else if (tableName === 'authorized_members' && (!retryRows || retryRows.length === 0)) {
          await (supabase.from('authorized_members') as any).upsert({
            npm: cleanId,
            nim: payload.nim || cleanId,
            ...coreWithJabatan,
            is_claimed: true,
          });
        }
        return;
      }
      console.warn(`Catatan Supabase ${tableName}:`, error.message);
      return;
    }

    // Jika baris belum ada di authorized_members, lakukan upsert agar tersimpan ke cloud
    if (tableName === 'authorized_members' && (!updatedRows || updatedRows.length === 0)) {
      const { error: upsertErr } = await (supabase.from('authorized_members') as any).upsert({
        npm: cleanId,
        nim: payload.nim || cleanId,
        ...dbDataWithJabatan,
        is_claimed: true,
      });
      if (upsertErr) {
        const coreWithJabatan = payload.jabatan ? { ...baseDbData, jabatan: payload.jabatan.trim() } : baseDbData;
        await (supabase.from('authorized_members') as any).upsert({
          npm: cleanId,
          nim: payload.nim || cleanId,
          ...coreWithJabatan,
          is_claimed: true,
        });
      }
    }
  };

  try {
    await updateTableSafely('authorized_members');
    await updateTableSafely('profiles');
    await updateTableSafely('member_evaluations');
  } catch (err: any) {
    dbError = err;
    console.warn('Catatan koneksi database:', err?.message);
  }

  return { success: true, error: dbError?.message };
}
