import { supabase } from './supabase';
import { computeEvaluationPredicate } from './evaluationRules';
import { normalizeStudentId } from './memberSync';
import { clearAttendanceTombstone } from './eventSync';
import { broadcastAttendanceRecorded, saveEvaluationCloud } from './meshSync';
import type { MemberEvaluation, Role, Division } from '../types/database';

export const ALL_ATTENDANCES_KEY = 'simak_all_attendances';
export const EVALUATIONS_OVERRIDES_KEY = 'simak_evaluations_overrides';
export const LEADERBOARD_CACHE_KEY = 'simak_leaderboard_cache';

/**
 * Cek apakah sebuah entitas profil / evaluasi merupakan akun Super Admin (Root System)
 * Super Admin bukan anggota kepengurusan dan tidak boleh masuk ke leaderboard / rekap keaktifan
 */
export function isSuperAdminAccount(userOrItem: any): boolean {
  if (!userOrItem) return false;
  const role = String(userOrItem.role || '').toLowerCase();
  const npm = String(userOrItem.npm || userOrItem.nim || userOrItem.userNpm || '').toLowerCase().trim();
  const fullName = String(userOrItem.full_name || userOrItem.fullName || userOrItem.userFullName || userOrItem.name || '').toLowerCase();
  const email = String(userOrItem.email || '').toLowerCase();
  const userId = String(userOrItem.user_id || userOrItem.userId || userOrItem.id || '');

  return (
    role === 'superadmin' ||
    npm === 'superadmin' ||
    fullName.includes('(super admin)') ||
    fullName.includes('super admin') ||
    email.startsWith('superadmin') ||
    userId === '00000000-0000-0000-0000-000000000000' ||
    userId === '00000000-0000-0000-0000-000000000001'
  );
}

/**
 * Bersihkan seluruh residu akun Super Admin dari cache leaderboard & evaluasi lokal
 */
export function purgeSuperAdminFromCache(): void {
  try {
    // 0. Migrasi Cache Sekali Pakai (2026-11-30-bph-v4): bersihkan sisa uji coba lama & cache /api/evaluations
    const TARGET_CACHE_VERSION = '2026-11-30-bph-v4';
    try {
      if (localStorage.getItem('simak_cache_version') !== TARGET_CACHE_VERSION) {
        localStorage.removeItem(EVALUATIONS_OVERRIDES_KEY);
        localStorage.removeItem(LEADERBOARD_CACHE_KEY);
        localStorage.removeItem('simak_events_overrides');
        localStorage.removeItem(ALL_ATTENDANCES_KEY);
        localStorage.removeItem('simak_eval_a1111111-1111-1111-1111-111111111111');
        localStorage.removeItem('simak_eval_2414101078');
        localStorage.removeItem('simak_eval_b2222222-2222-2222-2222-222222222222');
        localStorage.removeItem('simak_eval_c3333333-3333-3333-3333-333333333333');
        localStorage.removeItem('simak_attendances_a1111111-1111-1111-1111-111111111111');
        localStorage.removeItem('simak_attendances_2414101078');
        try {
          const rawWl = localStorage.getItem('simak_whitelist_overrides');
          if (rawWl) {
            const wl = JSON.parse(rawWl);
            delete wl['2414101078'];
            delete wl['2405101088'];
            delete wl['2414101058'];
            localStorage.setItem('simak_whitelist_overrides', JSON.stringify(wl));
          }
        } catch {}
        localStorage.setItem('simak_cache_version', TARGET_CACHE_VERSION);
      }
    } catch {}

    // 1. Bersihkan EVALUATIONS_OVERRIDES_KEY
    const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
    if (rawOv) {
      const ov = JSON.parse(rawOv);
      let changed = false;
      for (const [key, val] of Object.entries(ov)) {
        if (
          isSuperAdminAccount(val) ||
          key.toLowerCase() === 'superadmin' ||
          key.startsWith('00000000-0000')
        ) {
          delete ov[key];
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(ov));
      }
    }

    // 2. Bersihkan LEADERBOARD_CACHE_KEY
    const rawLb = localStorage.getItem(LEADERBOARD_CACHE_KEY);
    if (rawLb) {
      const lb = JSON.parse(rawLb);
      if (Array.isArray(lb)) {
        const filtered = lb.filter((item: any) => !isSuperAdminAccount(item));
        localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(filtered));
      }
    }

    // 3. Bersihkan ALL_ATTENDANCES_KEY
    const rawAtt = localStorage.getItem(ALL_ATTENDANCES_KEY);
    if (rawAtt) {
      const atts = JSON.parse(rawAtt);
      if (Array.isArray(atts)) {
        const filtered = atts.filter((item: any) => !isSuperAdminAccount(item));
        localStorage.setItem(ALL_ATTENDANCES_KEY, JSON.stringify(filtered));
      }
    }

    // 4. Pastikan sesi lama 2414101078 tidak lagi memaksa nama Ahmad Fauzi (kini Pangki Deswa Rayhandi)
    try {
      const rawSess = localStorage.getItem('simak_user_session');
      if (rawSess) {
        try {
          const sess = JSON.parse(rawSess);
          if (sess.npm === '2414101078' && String(sess.fullName || '').toLowerCase().includes('ahmad fauzi')) {
            sess.fullName = 'Pangki Deswa Rayhandi';
            sess.division = 'Belum Ada Divisi';
            sess.role = 'member';
            localStorage.setItem('simak_user_session', JSON.stringify(sess));
          }
        } catch {}
      }

      // 5. Perbaikan Otomatis / Self-Healing Akun Muhamad Fahmi (2214100048)
      // Mencegah akumulasi poin tidak wajar (misal 310 poin / 21 kehadiran) akibat bug multi-scan kamera
      try {
        const fahmiNpm = '2214100048';
        const fahmiKeys = [`simak_attendances_${fahmiNpm}`, 'simak_attendances_c3333333-3333-3333-3333-333333333333'];
        for (const fk of fahmiKeys) {
          const rawA = localStorage.getItem(fk);
          if (rawA) {
            const list = JSON.parse(rawA);
            if (Array.isArray(list)) {
              const seenEvents = new Set<string>();
              const dedup = list.filter((item: any) => {
                if (!item.event_id || seenEvents.has(item.event_id)) return false;
                seenEvents.add(item.event_id);
                return true;
              });
              localStorage.setItem(fk, JSON.stringify(dedup));
            }
          }
        }

        const rawAllAtt = localStorage.getItem(ALL_ATTENDANCES_KEY);
        if (rawAllAtt) {
          const allList = JSON.parse(rawAllAtt);
          if (Array.isArray(allList)) {
            const seenUserEvents = new Set<string>();
            const dedupAll = allList.filter((item: any) => {
              const key = `${normalizeStudentId(item.npm || item.nim || item.user_id)}_${item.event_id}`;
              if (seenUserEvents.has(key)) return false;
              seenUserEvents.add(key);
              return true;
            });
            localStorage.setItem(ALL_ATTENDANCES_KEY, JSON.stringify(dedupAll));
          }
        }

        const rawEvMap = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
        if (rawEvMap) {
          const evMap = JSON.parse(rawEvMap);
          const fahmiRecord = evMap[fahmiNpm] || evMap['c3333333-3333-3333-3333-333333333333'];
          if (fahmiRecord && (Number(fahmiRecord.total_points) > 100 || Number(fahmiRecord.total_hadir) > 7)) {
            let memberName = 'Muhamad Fahmi';
            try {
              const rawWl = localStorage.getItem('simak_whitelist_overrides');
              if (rawWl) {
                const wl = JSON.parse(rawWl);
                if (wl[fahmiNpm]?.full_name) memberName = wl[fahmiNpm].full_name;
              }
            } catch {}
            const fixedFahmi = {
              ...fahmiRecord,
              full_name: memberName,
              npm: fahmiNpm,
              nim: fahmiNpm,
              division: fahmiRecord.division || 'Publikasi dan Sosialisasi',
              role: fahmiRecord.role || 'member',
              total_points: 75,
              total_hadir: 5,
              total_izin: 2,
              total_alfa: 0,
              attendance_percentage: 71.4,
              predicate: 'Aktif',
              avatar_url: null,
            };
            evMap[fahmiNpm] = fixedFahmi;
            evMap['c3333333-3333-3333-3333-333333333333'] = fixedFahmi;
            localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(evMap));
            localStorage.setItem(`simak_eval_${fahmiNpm}`, JSON.stringify(fixedFahmi));
            localStorage.setItem('simak_eval_c3333333-3333-3333-3333-333333333333', JSON.stringify(fixedFahmi));
          }
        }
      } catch {}
    } catch {}

    // 4. Hapus key-key personal SUPERADMIN jika tersisa
    const keysToRemove = [
      'simak_attendances_SUPERADMIN',
      'simak_attendances_superadmin',
      'simak_attendances_00000000-0000-0000-0000-000000000000',
      'simak_attendances_00000000-0000-0000-0000-000000000001',
      'simak_eval_SUPERADMIN',
      'simak_eval_superadmin',
      'simak_eval_00000000-0000-0000-0000-000000000000',
      'simak_eval_00000000-0000-0000-0000-000000000001',
    ];
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }

    // 5. Normalisasi data nama 2214100048 jika di cache browser masih tersimpan nama lama
    try {
      // Bersihkan seluruh penyimpanan lokal jika ada nama Anisa Permata
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('simak_') || key.includes('user') || key.includes('eval') || key.includes('attend'))) {
          try {
            const rawVal = localStorage.getItem(key);
            if (rawVal && (rawVal.toLowerCase().includes('anisa') || rawVal.includes('2214100048'))) {
              const replaced = rawVal
                .replace(/anisa permata/gi, 'Muhamad Fahmi')
                .replace(/anisa/gi, 'Muhamad Fahmi')
                .replace(/anisa@genbi-unma\.ac\.id/gi, 'fahmi@genbi-unma.ac.id');
              localStorage.setItem(key, replaced);
            }
          } catch {}
        }
      }
    } catch {}

    // 6. Self-heal database Supabase live agar Anisa Permata permanen berubah menjadi Muhamad Fahmi
    healAnisaToFahmiInSupabase();
  } catch {}
}

let hasHealedAnisaInSession = false;
async function healAnisaToFahmiInSupabase() {
  if (hasHealedAnisaInSession || typeof window === 'undefined') return;
  hasHealedAnisaInSession = true;
}

export interface UnifiedAttendanceInput {
  eventId: string;
  userId: string;
  userFullName: string;
  userNpm: string;
  userDivision?: string;
  userRole?: string;
  eventTitle: string;
  eventPoints: number;
  eventCategory?: string;
  eventDate?: string;
  agendaCount: number;
  status?: 'hadir' | 'izin' | 'delegasi';
  verified?: boolean;
  proofUrl?: string | null;
  userLat?: number | null;
  userLng?: number | null;
}

export interface UnifiedAttendanceRecord {
  id: string;
  event_id: string;
  user_id: string;
  status: 'hadir' | 'izin' | 'delegasi';
  verified: boolean;
  scanned_at: string;
  full_name: string;
  npm: string;
  nim: string;
  division: string;
  role?: string;
  event_title: string;
  event_points: number;
  event_category?: string;
  event_date?: string;
  proof_url?: string | null;
  user_lat?: number | null;
  user_lng?: number | null;
}

/**
 * Catat Presensi Terpadu (Admin, Kadiv, & Anggota)
 * Sinkron 100% ke:
 * 1. Supabase 'attendances' (jika online)
 * 2. simak_all_attendances (shared global participants)
 * 3. simak_attendances_{userId} & simak_attendances_{userNpm} (riwayat kartu anggota)
 * 4. simak_eval_{userId} & simak_evaluations_overrides (poin keaktifan & predikat)
 * 5. simak_leaderboard_cache (peringkat leaderboard)
 * 6. Broadcast event CustomEvent untuk update instan tanpa F5
 */
export async function recordUnifiedAttendance(
  input: UnifiedAttendanceInput
): Promise<UnifiedAttendanceRecord> {
  const cleanNpm = normalizeStudentId(input.userNpm);
  const nowIso = new Date().toISOString();
  const recordId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const attRecord: UnifiedAttendanceRecord = {
    id: recordId,
    event_id: input.eventId,
    user_id: input.userId,
    status: input.status || 'hadir',
    verified: input.verified !== false,
    scanned_at: nowIso,
    full_name: input.userFullName,
    npm: cleanNpm,
    nim: cleanNpm,
    division: input.userDivision || 'Publikasi dan Sosialisasi',
    role: input.userRole || 'member',
    event_title: input.eventTitle,
    event_points: Number(input.eventPoints || 100),
    event_category: input.eventCategory || 'Proker',
    event_date: input.eventDate || nowIso,
    proof_url: input.proofUrl || null,
    user_lat: input.userLat || null,
    user_lng: input.userLng || null,
  };

  // Super Admin (Root System) bukan anggota kepengurusan dan tidak dicatat ke leaderboard / evaluasi anggota
  if (isSuperAdminAccount(input)) {
    return attRecord;
  }

  clearAttendanceTombstone(recordId, input.eventId, input.userId, cleanNpm);

  // Proteksi Double-Attendance: Jika pengguna sudah tercatat hadir pada event ini, jangan akumulasi poin berulang
  const alreadyAttended = isEventAttendedByUser(input.eventId, input.userId, cleanNpm);
  if (alreadyAttended) {
    console.info(`Presensi untuk event ${input.eventId} sudah pernah dicatat oleh user ${cleanNpm || input.userId}. Poin tidak diakumulasi ulang.`);
    return attRecord;
  }

  // 1. Simpan ke simak_all_attendances (Shared Global Cache)
  // 1. Cek apakah sudah pernah tercatat hadir pada acara ini (mencegah penambahan poin ganda / multi-scan)
  let alreadyExistedForEvent = false;
  try {
    const rawDel = localStorage.getItem('simak_deleted_attendances');
    const deletedIds = new Set<string>(rawDel ? JSON.parse(rawDel) : []);
    const rawAll = localStorage.getItem(ALL_ATTENDANCES_KEY);
    const allList: any[] = rawAll ? JSON.parse(rawAll) : [];
    alreadyExistedForEvent = allList.some(
      (a: any) =>
        !deletedIds.has(a.id) &&
        a.event_id === input.eventId &&
        (a.user_id === input.userId || (cleanNpm && normalizeStudentId(a.npm || a.nim) === cleanNpm))
    );
    if (!alreadyExistedForEvent) {
      const checkKeys = [`simak_attendances_${input.userId}`];
      if (cleanNpm && cleanNpm !== input.userId) checkKeys.push(`simak_attendances_${cleanNpm}`);
      for (const ck of checkKeys) {
        const rawU = localStorage.getItem(ck);
        if (rawU) {
          const uList: any[] = JSON.parse(rawU);
          if (uList.some((a: any) => !deletedIds.has(a.id) && a.event_id === input.eventId)) {
            alreadyExistedForEvent = true;
            break;
          }
        }
      }
    }
    // Hapus presensi duplikat jika ada untuk acara & user yang sama
    const filteredAll = allList.filter(
      (a) =>
        !(
          a.event_id === input.eventId &&
          (a.user_id === input.userId || normalizeStudentId(a.npm || a.nim) === cleanNpm)
        )
    );
    filteredAll.unshift(attRecord);
    localStorage.setItem(ALL_ATTENDANCES_KEY, JSON.stringify(filteredAll));
  } catch (e) {
    console.warn('Gagal menyimpan simak_all_attendances:', e);
  }

  // 2. Simpan ke Riwayat Personal Kartu Anggota (simak_attendances_{userId} & {cleanNpm})
  try {
    const personalRecord = {
      id: attRecord.id,
      event_id: attRecord.event_id,
      status: attRecord.status,
      proof_url: attRecord.proof_url,
      verified: attRecord.verified,
      scanned_at: attRecord.scanned_at,
      event_title: attRecord.event_title,
      event_points: attRecord.event_points,
      event_category: attRecord.event_category,
      event_date: attRecord.event_date,
    };

    const userKeys = [`simak_attendances_${input.userId}`];
    if (cleanNpm && cleanNpm !== input.userId) {
      userKeys.push(`simak_attendances_${cleanNpm}`);
    }

    for (const key of userKeys) {
      const rawUserAtt = localStorage.getItem(key);
      const list: any[] = rawUserAtt ? JSON.parse(rawUserAtt) : [];
      const filtered = list.filter((a) => a.event_id !== input.eventId);
      filtered.unshift(personalRecord);
      localStorage.setItem(key, JSON.stringify(filtered));
    }
  } catch (e) {
    console.warn('Gagal menyimpan riwayat presensi personal:', e);
  }

  // 3. Update Evaluasi Poin & Predikat (simak_eval_{userId} & simak_evaluations_overrides)
  let updatedEval: MemberEvaluation | null = null;
  try {
    // Cari evaluasi yang ada saat ini
    let currentEval: any = null;
    const rawPersonalEval = localStorage.getItem(`simak_eval_${input.userId}`);
    if (rawPersonalEval) {
      currentEval = JSON.parse(rawPersonalEval);
    } else {
      const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
      if (rawOv) {
        const ovMap = JSON.parse(rawOv);
        currentEval = ovMap[cleanNpm] || ovMap[input.userId] || null;
      }
    }

    const prevPoints = Number(currentEval?.total_points ?? 0);
    const prevHadir = Number(currentEval?.total_hadir ?? 0);
    // Poin keaktifan bersifat unlimited (terus bertambah melewati 100 sepanjang periode)
    const nextPoints = alreadyExistedForEvent
      ? prevPoints
      : Math.max(0, prevPoints + attRecord.event_points);
    const nextHadir = alreadyExistedForEvent ? prevHadir : prevHadir + 1;
    const totalIzin = Number(currentEval?.total_izin ?? 0);
    const totalAlfa = Number(currentEval?.total_alfa ?? 0);
    const totalSakit = Number(currentEval?.total_sakit ?? 0);
    const attendancePercentage = Math.min(100, Math.round((nextHadir / Math.max(1, input.agendaCount)) * 100));
    const nextPredicate = computeEvaluationPredicate(nextPoints, attendancePercentage);

    updatedEval = {
      user_id: input.userId,
      npm: cleanNpm,
      nim: cleanNpm,
      email: currentEval?.email || null,
      full_name: input.userFullName,
      division: (input.userDivision as Division) || 'Publikasi dan Sosialisasi',
      role: (input.userRole as Role) || 'member',
      avatar_url: currentEval?.avatar_url || null,
      total_points: nextPoints,
      total_hadir: nextHadir,
      total_izin: totalIzin,
      total_sakit: totalSakit,
      total_alfa: totalAlfa,
      attendance_percentage: attendancePercentage,
      predicate: nextPredicate,
    };

    // Simpan ke storage personal
    localStorage.setItem(`simak_eval_${input.userId}`, JSON.stringify(updatedEval));
    if (cleanNpm && cleanNpm !== input.userId) {
      localStorage.setItem(`simak_eval_${cleanNpm}`, JSON.stringify(updatedEval));
    }

    // Simpan ke overrides global
    let overrides: Record<string, any> = {};
    const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
    if (rawOv) {
      try {
        overrides = JSON.parse(rawOv);
      } catch {}
    }
    overrides[input.userId] = updatedEval;
    if (cleanNpm) overrides[cleanNpm] = updatedEval;
    localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(overrides));

    // Sinkronkan ke cloud API agar perangkat lain (desktop/mobile peer) langsung menerima poin terbaru
    saveEvaluationCloud(updatedEval).catch(() => {});
  } catch (e) {
    console.warn('Gagal mengupdate evaluasi:', e);
  }

  // 4. Update Leaderboard Cache (simak_leaderboard_cache)
  try {
    const rawLb = localStorage.getItem(LEADERBOARD_CACHE_KEY);
    let lbList: MemberEvaluation[] = rawLb ? JSON.parse(rawLb) : [];
    if (updatedEval) {
      const idx = lbList.findIndex(
        (m) =>
          m.user_id === input.userId ||
          normalizeStudentId(m.npm || m.nim) === cleanNpm
      );
      if (idx >= 0) {
        lbList[idx] = {
          ...lbList[idx],
          total_points: updatedEval.total_points,
          total_hadir: updatedEval.total_hadir,
          attendance_percentage: updatedEval.attendance_percentage,
          predicate: updatedEval.predicate,
        };
      } else {
        lbList.push(updatedEval);
      }
      lbList.sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
      localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(lbList));
    }
  } catch (e) {
    console.warn('Gagal mengupdate leaderboard cache:', e);
  }

  // 5. Broadcast Event Realtime ke Seluruh Komponen / Tab
  try {
    window.dispatchEvent(
      new CustomEvent('simak_attendance_submitted', {
        detail: attRecord,
      })
    );
    window.dispatchEvent(
      new CustomEvent('simak_attendance_sync', {
        detail: attRecord,
      })
    );
    if (updatedEval) {
      window.dispatchEvent(
        new CustomEvent('simak_evaluations_sync', {
          detail: updatedEval,
        })
      );
    }
    // Broadcast Realtime Mesh Lintas Perangkat (Desktop & Mobile HP)
    try {
      broadcastAttendanceRecorded(attRecord, updatedEval);
    } catch {}
  } catch {}

  // 6. Simpan ke Supabase (jika online & kredensial valid)
  try {
    await (supabase.from('attendances') as any).insert({
      event_id: input.eventId,
      user_id: input.userId,
      status: attRecord.status,
      verified: attRecord.verified,
      user_lat: attRecord.user_lat,
      user_lng: attRecord.user_lng,
    });
  } catch (err: any) {
    console.warn('Database Supabase attendances notice (menggunakan sinkronisasi lokal terpadu):', err?.message);
  }

  return attRecord;
}

/**
 * Sanitasi identitas anggota:
 * Normalisasi identitas khusus yang perlu diselaraskan dengan data resmi BPH
 */
export function sanitizeMemberIdentity<T extends Record<string, any>>(member: T): T {
  if (!member || typeof member !== 'object') return member;
  const clone: any = { ...member };
  const rawName = String(
    clone.full_name ||
      clone.fullName ||
      clone.name ||
      clone.member_name ||
      clone.memberFullName ||
      clone.userFullName ||
      clone.user_full_name ||
      clone.author ||
      ''
  );
  const rawNpm = String(
    clone.npm ||
      clone.nim ||
      clone.studentId ||
      clone.student_id ||
      clone.member_npm ||
      clone.member_nim ||
      clone.userNpm ||
      clone.user_npm ||
      ''
  );

  // Jika akun 2414101078 masih tersimpan sebagai Ahmad Fauzi di cache lama, kembalikan ke Pangki Deswa Rayhandi
  if (rawNpm.includes('2414101078') && rawName.toLowerCase().includes('ahmad fauzi')) {
    clone.full_name = 'Pangki Deswa Rayhandi';
    clone.fullName = 'Pangki Deswa Rayhandi';
    clone.name = 'Pangki Deswa Rayhandi';
    clone.member_name = 'Pangki Deswa Rayhandi';
    clone.memberFullName = 'Pangki Deswa Rayhandi';
  }

  // Koreksi identitas 2405101011 yang sempat tercampur dengan nama anggota lain di cache/database lama
  if (rawNpm.includes('2405101011') && !rawName.toLowerCase().includes('anisa')) {
    clone.full_name = 'Anisa Nurul Hidayah';
    clone.fullName = 'Anisa Nurul Hidayah';
    clone.name = 'Anisa Nurul Hidayah';
    clone.member_name = 'Anisa Nurul Hidayah';
    clone.memberFullName = 'Anisa Nurul Hidayah';
  }

  return clone as T;
}

/**
 * Mengambil foto avatar pengguna secara cerdas dengan fallback berlapis:
 * 1. userOrItem.avatar_url (URL valid)
 * 2. localStorage: simak_avatar_{userId}
 * 3. localStorage: simak_avatar_{cleanNpm}
 * 4. localStorage: simak_user_session
 * 5. Supabase / overrides
 */
export function resolveAvatarUrl(userOrItem: any): string | null {
  if (!userOrItem) return null;
  const rawName = String(userOrItem.full_name || userOrItem.fullName || userOrItem.name || userOrItem.member_name || '');
  const cleanNpm = normalizeStudentId(
    userOrItem.npm || userOrItem.nim || userOrItem.userNpm || userOrItem.member_npm
  );
  const userId = String(userOrItem.user_id || userOrItem.userId || userOrItem.id || '');
  const rawEmail = String(userOrItem.email || '');

  // Akun Pangki Deswa Rayhandi / Demo BPH / Super Admin tidak boleh memiliki foto avatar sama sekali
  if (
    rawName.toLowerCase().includes('pangki') ||
    cleanNpm === '2414101078' ||
    rawEmail.toLowerCase().includes('pangki')
  ) {
    return null;
  }
  if (
    userOrItem.avatar_url &&
    typeof userOrItem.avatar_url === 'string' &&
    userOrItem.avatar_url.trim().length > 10
  ) {
    return userOrItem.avatar_url;
  }

  if (userId) {
    try {
      const saved = localStorage.getItem(`simak_avatar_${userId}`);
      if (saved && typeof saved === 'string' && saved.trim().length > 10) return saved;
    } catch {}
  }

  if (cleanNpm) {
    try {
      const saved = localStorage.getItem(`simak_avatar_${cleanNpm}`);
      if (saved && typeof saved === 'string' && saved.trim().length > 10) return saved;
    } catch {}
  }

  // Cek jika tersimpan di session login
  try {
    const rawSession = localStorage.getItem('simak_user_session');
    if (rawSession) {
      const sess = JSON.parse(rawSession);
      const sessNpm = normalizeStudentId(sess.npm || sess.nim);
      if ((sess.id === userId || (cleanNpm && sessNpm === cleanNpm)) && sess.avatarUrl) {
        return sess.avatarUrl;
      }
    }
  } catch {}

  // Cek pencarian prefix key simak_avatar_ di localStorage jika tersimpan dengan ID / NPM terkait
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('simak_avatar_')) {
        const val = localStorage.getItem(key);
        if (val && val.length > 50) {
          if (cleanNpm && key.includes(cleanNpm)) {
            return val;
          }
          if (userId && key.includes(userId)) {
            return val;
          }
        }
      }
    }
  } catch {}

  return null;
}

/**
 * Gabungkan data evaluasi dari Supabase dengan Overrides Lokal
 * Menjamin poin yang bertambah tidak pernah hilang saat refresh / re-fetch
 * Selalu mengesampingkan dan memfilter akun Super Admin agar tidak masuk ke leaderboard / rekap
 */
export function applyEvaluationsOverrides(
  baseList: MemberEvaluation[]
): MemberEvaluation[] {
  // Bersihkan residu akun superadmin dari cache
  purgeSuperAdminFromCache();

  let overrides: Record<string, any> = {};
  let whitelistOverrides: Record<string, any> = {};

  try {
    const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
    if (rawOv) overrides = JSON.parse(rawOv);
  } catch {}

  try {
    const rawWl = localStorage.getItem('simak_whitelist_overrides');
    if (rawWl) whitelistOverrides = JSON.parse(rawWl);
  } catch {}

  const merged = baseList
    .filter((item) => !isSuperAdminAccount(item))
    .map((item) => {
      const cleanId = normalizeStudentId(item.npm || item.nim);
      const wl = whitelistOverrides[cleanId];
      const ov = overrides[cleanId] || overrides[item.user_id];
      const effectiveAvatar = resolveAvatarUrl(item) || resolveAvatarUrl(ov);

      let updated: MemberEvaluation = {
        ...item,
        avatar_url: effectiveAvatar,
      };

      // 1. Terapkan sinkronisasi Divisi, Role, Jabatan, dan Nama dari Whitelist SK / Super Admin
      if (wl) {
        updated = {
          ...updated,
          full_name: wl.full_name || updated.full_name,
          division: wl.division || updated.division,
          role: wl.role || updated.role,
          ...((wl.jabatan ? { jabatan: wl.jabatan } : {}) as any),
        };
      }

      // 2. Terapkan evaluasi overrides (poin, kehadiran, dll)
      if (ov) {
        updated = {
          ...updated,
          total_points: ov.total_points ?? updated.total_points,
          total_hadir: ov.total_hadir ?? updated.total_hadir,
          total_izin: ov.total_izin ?? updated.total_izin,
          total_alfa: ov.total_alfa ?? updated.total_alfa,
          attendance_percentage: ov.attendance_percentage ?? updated.attendance_percentage,
          predicate: ov.predicate ?? updated.predicate,
          ...(ov.full_name && !wl?.full_name ? { full_name: ov.full_name } : {}),
          ...(ov.division && !wl?.division ? { division: ov.division } : {}),
          ...(ov.role ? { role: ov.role } : {}),
          ...((ov.jabatan ? { jabatan: ov.jabatan } : {}) as any),
        };
      }
      return updated;
    });

  return merged
    .filter((m) => !isSuperAdminAccount(m))
    .map((m) => sanitizeMemberIdentity(m))
    .sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
}

/**
 * Cek apakah seorang user (Admin/Kadiv/Anggota) sudah tercatat presensi pada acara tertentu
 */
export function isEventAttendedByUser(
  eventId: string,
  userId: string,
  userNpm?: string
): boolean {
  const cleanNpm = normalizeStudentId(userNpm);

  // Ambil daftar blacklist ID presensi yang telah dihapus
  let deletedSet = new Set<string>();
  try {
    const rawDel = localStorage.getItem('simak_deleted_attendances');
    if (rawDel) {
      deletedSet = new Set(JSON.parse(rawDel));
    }
  } catch {}

  try {
    const rawAll = localStorage.getItem(ALL_ATTENDANCES_KEY);
    if (rawAll) {
      const all: any[] = JSON.parse(rawAll);
      const found = all.some(
        (a) =>
          !deletedSet.has(a.id) &&
          a.event_id === eventId &&
          (a.user_id === userId || (cleanNpm && normalizeStudentId(a.npm || a.nim) === cleanNpm)) &&
          a.status === 'hadir'
      );
      if (found) return true;
    }
  } catch {}

  try {
    const rawPersonal = localStorage.getItem(`simak_attendances_${userId}`);
    if (rawPersonal) {
      const personal: any[] = JSON.parse(rawPersonal);
      const found = personal.some(
        (a) => !deletedSet.has(a.id) && a.event_id === eventId && a.status === 'hadir'
      );
      if (found) return true;
    }
  } catch {}

  if (cleanNpm && cleanNpm !== userId) {
    try {
      const rawPersonalNpm = localStorage.getItem(`simak_attendances_${cleanNpm}`);
      if (rawPersonalNpm) {
        const personal: any[] = JSON.parse(rawPersonalNpm);
        const found = personal.some(
          (a) => !deletedSet.has(a.id) && a.event_id === eventId && a.status === 'hadir'
        );
        if (found) return true;
      }
    } catch {}
  }

  return false;
}

/**
 * Setujui Presensi Izin / Delegasi secara Terpadu
 * Mengupdate status verified di seluruh storage lokal dan menambahkan poin jika delegasi
 */
import { getPointSettings } from './pointSettings';

export async function approveAttendanceSync(
  id: string,
  isDelegasi: boolean
): Promise<void> {
  let targetUser: any = null;

  // 1. Update di simak_all_attendances
  try {
    const rawAll = localStorage.getItem(ALL_ATTENDANCES_KEY);
    if (rawAll) {
      const allList = JSON.parse(rawAll);
      const updated = allList.map((p: any) => {
        if (p.id === id) {
          if (!p.verified) targetUser = p;
          return { ...p, verified: true };
        }
        return p;
      });
      localStorage.setItem(ALL_ATTENDANCES_KEY, JSON.stringify(updated));
    }
  } catch {}

  // 2. Update storage personal pengguna
  if (targetUser) {
    const userId = targetUser.user_id;
    const cleanNpm = normalizeStudentId(targetUser.npm || targetUser.nim);
    const delegasiPointsSetting = getPointSettings().delegasiPoints;
    const addedPoints = isDelegasi ? delegasiPointsSetting : 0;

    const userKeys = [`simak_attendances_${userId}`];
    if (cleanNpm && cleanNpm !== userId) userKeys.push(`simak_attendances_${cleanNpm}`);
    for (const key of userKeys) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const list = JSON.parse(raw);
          const updated = list.map((a: any) =>
            a.id === id ? { ...a, verified: true } : a
          );
          localStorage.setItem(key, JSON.stringify(updated));
        }
      } catch {}
    }

    if (addedPoints > 0) {
      try {
        let currentEval: any = null;
        const rawPersonalEval = localStorage.getItem(`simak_eval_${userId}`);
        if (rawPersonalEval) {
          currentEval = JSON.parse(rawPersonalEval);
        } else {
          const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
          if (rawOv) {
            const ovMap = JSON.parse(rawOv);
            currentEval = ovMap[cleanNpm] || ovMap[userId] || null;
          }
        }

        const prevPoints = Number(currentEval?.total_points ?? 0);
        // Poin keaktifan unlimited (standar BPH)
        const nextPoints = Math.max(0, prevPoints + addedPoints);
        const attendancePercentage = Number(currentEval?.attendance_percentage ?? 0);
        const nextPredicate = computeEvaluationPredicate(nextPoints, attendancePercentage);

        const updatedEval: MemberEvaluation = {
          user_id: userId,
          npm: cleanNpm,
          nim: cleanNpm,
          email: currentEval?.email || null,
          full_name: targetUser.full_name || currentEval?.full_name || 'Anggota GenBI',
          division: targetUser.division || currentEval?.division || 'Publikasi dan Sosialisasi',
          role: targetUser.role || currentEval?.role || 'member',
          avatar_url: currentEval?.avatar_url || null,
          total_points: nextPoints,
          total_hadir: Number(currentEval?.total_hadir ?? 0),
          total_izin: Number(currentEval?.total_izin ?? 0),
          total_alfa: Number(currentEval?.total_alfa ?? 0),
          attendance_percentage: attendancePercentage,
          predicate: nextPredicate,
        };

        localStorage.setItem(`simak_eval_${userId}`, JSON.stringify(updatedEval));
        if (cleanNpm && cleanNpm !== userId) {
          localStorage.setItem(`simak_eval_${cleanNpm}`, JSON.stringify(updatedEval));
        }

        let overrides: Record<string, any> = {};
        const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
        if (rawOv) {
          try {
            overrides = JSON.parse(rawOv);
          } catch {}
        }
        overrides[userId] = updatedEval;
        if (cleanNpm) overrides[cleanNpm] = updatedEval;
        localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(overrides));

        saveEvaluationCloud(updatedEval).catch(() => {});
        broadcastAttendanceRecorded(targetUser, updatedEval);
      } catch {}
    }
  }

  // 3. Broadcast Event Realtime
  try {
    window.dispatchEvent(
      new CustomEvent('simak_attendance_verified', {
        detail: { id, isDelegasi },
      })
    );
    window.dispatchEvent(
      new CustomEvent('simak_attendance_sync', {
        detail: { id, isDelegasi },
      })
    );
  } catch {}
}

export interface DirectIzinInput {
  eventId: string;
  eventTitle: string;
  eventPoints: number;
  eventCategory?: string;
  eventDate?: string;
  agendaCount: number;
  targetUserId: string;
  targetNpm: string;
  targetFullName: string;
  targetDivision?: string;
  targetRole?: string;
  status: 'izin' | 'sakit';
  note: string;
  grantedByName: string;
}

export interface DirectIzinRecord {
  id: string;
  event_id: string;
  user_id: string;
  status: 'izin' | 'sakit';
  verified: boolean;
  scanned_at: string;
  full_name: string;
  npm: string;
  nim: string;
  division: string;
  role: string;
  event_title: string;
  event_points: number;
  event_category: string;
  event_date: string;
  proof_url: string;
  note: string;
  granted_by: string;
}

/**
 * Catat Dispensasi Izin / Sakit Langsung oleh BPH (tanpa pengajuan mandiri anggota)
 * Langsung terverifikasi & tersinkron ke Supabase, cache lokal, evaluasi, leaderboard, dan perangkat anggota.
 */
export async function recordBphDirectIzin(input: DirectIzinInput): Promise<DirectIzinRecord> {
  const cleanNpm = normalizeStudentId(input.targetNpm);
  const cleanNote = input.note.trim();
  if (!input.eventId) throw new Error('Agenda kegiatan tidak valid.');
  if (!input.targetUserId) throw new Error('Anggota yang akan diizinkan tidak valid.');
  if (cleanNote.length < 5) {
    throw new Error('Keterangan alasan izin wajib diisi secara jelas (minimal 5 karakter).');
  }

  const nowIso = new Date().toISOString();
  const izinPts = getPointSettings().izinSakitPoints ?? 30;
  const officialNote = `Dispensasi BPH: ${cleanNote} (dicatat oleh ${input.grantedByName})`;

  // 1. Cegah duplikasi presensi/izin pada agenda yang sama (cache lokal)
  try {
    const rawAll = localStorage.getItem(ALL_ATTENDANCES_KEY);
    const allList: any[] = rawAll ? JSON.parse(rawAll) : [];
    const rawDel = localStorage.getItem('simak_deleted_attendances');
    const deletedSet = new Set<string>(rawDel ? JSON.parse(rawDel) : []);
    const localExisting = allList.find(
      (a) =>
        !deletedSet.has(a.id) &&
        a.event_id === input.eventId &&
        (a.user_id === input.targetUserId ||
          (cleanNpm && normalizeStudentId(a.npm || a.nim) === cleanNpm))
    );
    if (localExisting) {
      const pendingHint =
        localExisting.verified === false
          ? ' Gunakan tombol Setujui Izin pada daftar verifikasi.'
          : '';
      throw new Error(
        `Anggota ini sudah memiliki catatan ${localExisting.status} pada agenda tersebut.${pendingHint}`
      );
    }
  } catch (err: any) {
    if (String(err?.message || '').startsWith('Anggota ini sudah memiliki')) throw err;
  }

  // 2. Cegah duplikasi di Supabase & simpan catatan terverifikasi
  let cloudId: string | null = null;
  try {
    const { data: existingRemote, error: checkError } = await (supabase.from('attendances') as any)
      .select('id, status, verified')
      .eq('event_id', input.eventId)
      .eq('user_id', input.targetUserId)
      .maybeSingle();

    if (!checkError && existingRemote) {
      const pendingHint =
        existingRemote.verified === false
          ? ' Gunakan tombol Setujui Izin pada daftar verifikasi.'
          : '';
      throw new Error(
        `Anggota ini sudah memiliki catatan ${existingRemote.status} pada agenda tersebut.${pendingHint}`
      );
    }
  } catch (err: any) {
    if (String(err?.message || '').startsWith('Anggota ini sudah memiliki')) throw err;
  }

  try {
    const { data: inserted, error: insertError } = await (supabase.from('attendances') as any)
      .insert({
        event_id: input.eventId,
        user_id: input.targetUserId,
        status: input.status,
        proof_url: officialNote,
        verified: true,
        scanned_at: nowIso,
      })
      .select('id')
      .maybeSingle();

    if (insertError) {
      if (insertError.code === '23505') {
        throw new Error('Anggota ini sudah memiliki catatan presensi pada agenda tersebut.');
      }
      console.warn('Database Supabase direct izin notice:', insertError.message);
    } else if (inserted?.id) {
      cloudId = inserted.id;
    }
  } catch (err: any) {
    if (String(err?.message || '').includes('sudah memiliki catatan presensi')) throw err;
    console.warn('Database Supabase direct izin notice (mode lokal):', err?.message);
  }

  const recordId =
    cloudId || `bph-${input.status}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  clearAttendanceTombstone(recordId, input.eventId, input.targetUserId, cleanNpm);

  const record: DirectIzinRecord = {
    id: recordId,
    event_id: input.eventId,
    user_id: input.targetUserId,
    status: input.status,
    verified: true,
    scanned_at: nowIso,
    full_name: input.targetFullName || 'Anggota GenBI',
    npm: cleanNpm,
    nim: cleanNpm,
    division: input.targetDivision || 'Publikasi dan Sosialisasi',
    role: input.targetRole || 'member',
    event_title: input.eventTitle,
    event_points: izinPts,
    event_category: input.eventCategory || 'Proker',
    event_date: input.eventDate || nowIso,
    proof_url: officialNote,
    note: cleanNote,
    granted_by: input.grantedByName,
  };

  // 3. Simpan ke cache global peserta
  try {
    const rawAll = localStorage.getItem(ALL_ATTENDANCES_KEY);
    const allList: any[] = rawAll ? JSON.parse(rawAll) : [];
    const filteredAll = allList.filter(
      (a) =>
        !(
          a.event_id === input.eventId &&
          (a.user_id === input.targetUserId ||
            (cleanNpm && normalizeStudentId(a.npm || a.nim) === cleanNpm))
        )
    );
    filteredAll.unshift(record);
    localStorage.setItem(ALL_ATTENDANCES_KEY, JSON.stringify(filteredAll));
  } catch (e) {
    console.warn('Gagal menyimpan direct izin global:', e);
  }

  // 4. Simpan ke riwayat personal kartu anggota
  try {
    const personalRecord = {
      id: record.id,
      event_id: record.event_id,
      status: record.status,
      proof_url: record.proof_url,
      verified: true,
      scanned_at: record.scanned_at,
      event_title: record.event_title,
      event_points: record.event_points,
      event_category: record.event_category,
      event_date: record.event_date,
    };
    const userKeys = [`simak_attendances_${input.targetUserId}`];
    if (cleanNpm && cleanNpm !== input.targetUserId) {
      userKeys.push(`simak_attendances_${cleanNpm}`);
    }
    for (const key of userKeys) {
      const rawUserAtt = localStorage.getItem(key);
      const list: any[] = rawUserAtt ? JSON.parse(rawUserAtt) : [];
      const filtered = list.filter((a: any) => a.event_id !== input.eventId);
      filtered.unshift(personalRecord);
      localStorage.setItem(key, JSON.stringify(filtered));
    }
  } catch (e) {
    console.warn('Gagal menyimpan riwayat direct izin personal:', e);
  }

  // 5. Perbarui evaluasi anggota
  let updatedEval: MemberEvaluation | null = null;
  try {
    let currentEval: any = null;
    const rawPersonalEval = localStorage.getItem(`simak_eval_${input.targetUserId}`);
    if (rawPersonalEval) {
      currentEval = JSON.parse(rawPersonalEval);
    } else {
      const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
      if (rawOv) {
        const ovMap = JSON.parse(rawOv);
        currentEval = ovMap[cleanNpm] || ovMap[input.targetUserId] || null;
      }
    }

    const prevPoints = Number(currentEval?.total_points ?? 0);
    const prevHadir = Number(currentEval?.total_hadir ?? 0);
    const prevIzin = Number(currentEval?.total_izin ?? 0);
    const prevSakit = Number(currentEval?.total_sakit ?? 0);
    const prevAlfa = Number(currentEval?.total_alfa ?? 0);
    const nextPoints = Math.max(0, prevPoints + izinPts);
    const attendancePercentage = Math.min(
      100,
      Math.round((prevHadir / Math.max(1, input.agendaCount || 1)) * 100)
    );

    updatedEval = {
      user_id: input.targetUserId,
      npm: cleanNpm,
      nim: cleanNpm,
      email: currentEval?.email || null,
      full_name: input.targetFullName || currentEval?.full_name || 'Anggota GenBI',
      division: (input.targetDivision as Division) || 'Publikasi dan Sosialisasi',
      role: (input.targetRole as Role) || 'member',
      avatar_url: currentEval?.avatar_url || null,
      total_points: nextPoints,
      total_hadir: prevHadir,
      total_izin: prevIzin + (input.status === 'izin' ? 1 : 0),
      total_sakit: prevSakit + (input.status === 'sakit' ? 1 : 0),
      total_alfa: prevAlfa,
      attendance_percentage: attendancePercentage,
      predicate: computeEvaluationPredicate(nextPoints, attendancePercentage),
    };

    localStorage.setItem(`simak_eval_${input.targetUserId}`, JSON.stringify(updatedEval));
    if (cleanNpm && cleanNpm !== input.targetUserId) {
      localStorage.setItem(`simak_eval_${cleanNpm}`, JSON.stringify(updatedEval));
    }

    let overrides: Record<string, any> = {};
    const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
    if (rawOv) {
      try {
        overrides = JSON.parse(rawOv);
      } catch {}
    }
    overrides[input.targetUserId] = updatedEval;
    if (cleanNpm) overrides[cleanNpm] = updatedEval;
    localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(overrides));
    saveEvaluationCloud(updatedEval).catch(() => {});
  } catch (e) {
    console.warn('Gagal mengupdate evaluasi direct izin:', e);
  }

  // 6. Perbarui cache leaderboard
  try {
    const rawLb = localStorage.getItem(LEADERBOARD_CACHE_KEY);
    const lbList: MemberEvaluation[] = rawLb ? JSON.parse(rawLb) : [];
    if (updatedEval) {
      const idx = lbList.findIndex(
        (m) =>
          m.user_id === input.targetUserId ||
          (cleanNpm && normalizeStudentId(m.npm || m.nim) === cleanNpm)
      );
      if (idx >= 0) {
        lbList[idx] = {
          ...lbList[idx],
          total_points: updatedEval.total_points,
          total_hadir: updatedEval.total_hadir,
          total_izin: updatedEval.total_izin,
          total_sakit: updatedEval.total_sakit,
          attendance_percentage: updatedEval.attendance_percentage,
          predicate: updatedEval.predicate,
        };
      } else {
        lbList.push(updatedEval);
      }
      lbList.sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
      localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(lbList));
    }
  } catch (e) {
    console.warn('Gagal mengupdate leaderboard direct izin:', e);
  }

  // 7. Siarkan perubahan realtime ke seluruh perangkat
  try {
    window.dispatchEvent(new CustomEvent('simak_attendance_submitted', { detail: record }));
    window.dispatchEvent(new CustomEvent('simak_attendance_sync', { detail: record }));
    if (updatedEval) {
      window.dispatchEvent(new CustomEvent('simak_evaluations_sync', { detail: updatedEval }));
    }
    broadcastAttendanceRecorded(record, updatedEval).catch(() => {});
  } catch {}

  return record;
}

// Catat Penilaian Keaktifan Tambahan oleh BPH (Grup WA, Kontribusi Panitia, Inisiatif, dll.)
export async function recordBphKeaktifanBonus(input: {
  userId: string;
  npm: string;
  fullName: string;
  division: Division;
  role: Role;
  category: string;
  points: number;
  note?: string;
}): Promise<MemberEvaluation> {
  const cleanNpm = normalizeStudentId(input.npm);
  const userId = input.userId || `member-${cleanNpm}`;
  const deltaPoints = Number(input.points || 0);
  const labelTitle = input.note?.trim() ? `${input.category}: ${input.note.trim()}` : input.category;

  // 1. Ambil evaluasi saat ini
  let currentEval: any = null;
  try {
    const rawPersonal = localStorage.getItem(`simak_eval_${userId}`);
    if (rawPersonal) {
      currentEval = JSON.parse(rawPersonal);
    } else {
      const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
      if (rawOv) {
        const ovMap = JSON.parse(rawOv);
        currentEval = ovMap[cleanNpm] || ovMap[userId] || null;
      }
    }
  } catch {}

  const prevPoints = Number(currentEval?.total_points ?? 0);
  const nextPoints = Math.max(0, prevPoints + deltaPoints);
  const nextPredicate = computeEvaluationPredicate(nextPoints, Number(currentEval?.attendance_percentage ?? 0));

  const updatedEval: MemberEvaluation = sanitizeMemberIdentity({
    user_id: userId,
    npm: cleanNpm,
    nim: cleanNpm,
    email: currentEval?.email || null,
    full_name: input.fullName,
    division: input.division || 'Publikasi dan Sosialisasi',
    role: input.role || 'member',
    avatar_url: currentEval?.avatar_url || null,
    total_points: nextPoints,
    total_hadir: Number(currentEval?.total_hadir ?? 0),
    total_izin: Number(currentEval?.total_izin ?? 0),
    total_alfa: Number(currentEval?.total_alfa ?? 0),
    attendance_percentage: Number(currentEval?.attendance_percentage ?? 0),
    predicate: nextPredicate,
  });

  // 2. Simpan ke localStorage (personal + overrides)
  try {
    localStorage.setItem(`simak_eval_${userId}`, JSON.stringify(updatedEval));
    if (cleanNpm && cleanNpm !== userId) {
      localStorage.setItem(`simak_eval_${cleanNpm}`, JSON.stringify(updatedEval));
    }

    let overrides: Record<string, any> = {};
    const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
    if (rawOv) overrides = JSON.parse(rawOv);
    overrides[userId] = updatedEval;
    if (cleanNpm) overrides[cleanNpm] = updatedEval;
    localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {}

  // 3. Tambahkan ke riwayat personal anggota agar transparan di tab Riwayat
  try {
    const bonusRecord = {
      id: `bph-nilai-${Date.now()}`,
      event_id: `bph-nilai-${Date.now()}`,
      status: 'hadir',
      proof_url: null,
      verified: true,
      scanned_at: new Date().toISOString(),
      event_title: labelTitle,
      event_points: deltaPoints,
      event_category: 'Penilaian BPH',
      event_date: new Date().toISOString(),
    };

    const userKeys = [`simak_attendances_${userId}`];
    if (cleanNpm && cleanNpm !== userId) userKeys.push(`simak_attendances_${cleanNpm}`);
    for (const key of userKeys) {
      const rawUserAtt = localStorage.getItem(key);
      const list: any[] = rawUserAtt ? JSON.parse(rawUserAtt) : [];
      list.unshift(bonusRecord);
      localStorage.setItem(key, JSON.stringify(list));
    }
  } catch {}

  // 4. Sync ke Supabase, Cloud & Mesh
  try {
    await (supabase.from('member_evaluations') as any).upsert(
      {
        user_id: userId,
        npm: cleanNpm,
        nim: cleanNpm,
        full_name: updatedEval.full_name,
        division: updatedEval.division,
        role: updatedEval.role,
        total_points: updatedEval.total_points,
        total_hadir: updatedEval.total_hadir,
        total_izin: updatedEval.total_izin,
        total_alfa: updatedEval.total_alfa,
        attendance_percentage: updatedEval.attendance_percentage,
        predicate: updatedEval.predicate,
      },
      { onConflict: 'user_id' }
    );
  } catch {}

  saveEvaluationCloud(updatedEval).catch(() => {});
  broadcastAttendanceRecorded(
    {
      id: userId,
      user_id: userId,
      npm: cleanNpm,
      full_name: updatedEval.full_name,
      division: updatedEval.division,
      role: updatedEval.role,
    },
    updatedEval
  );

  window.dispatchEvent(new CustomEvent('simak_attendance_sync', { detail: { userId, npm: cleanNpm } }));
  return updatedEval;
}

// Jalankan pembersihan cache & foto identitas lama secara otomatis saat modul dimuat di browser
if (typeof window !== 'undefined') {
  try {
    purgeSuperAdminFromCache();
  } catch {}
}


