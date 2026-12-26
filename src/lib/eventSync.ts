import { identityFilter } from './identityFilter';
import { supabase } from './supabase';
import { computeEvaluationPredicate } from './evaluationRules';
import { Event as EventType } from '../types/database';
import { normalizeStudentId } from './memberSync';
import {
  broadcastEventMutated,
  broadcastEventDeleted,
  toggleEventLockCloud,
  broadcastAttendanceDeleted,
} from './meshSync';

const EVENTS_OVERRIDES_KEY = 'simak_events_overrides';
const DELETED_EVENTS_KEY = 'simak_deleted_events';
const DELETED_ATTENDANCES_KEY = 'simak_deleted_attendances';
const ALL_ATTENDANCES_KEY = 'simak_all_attendances';
const CLOUD_TOMBSTONES_QR_TOKEN = 'SIMAK_SYNC_TOMBSTONES_V1';

/**
 * Ambil daftar ID presensi & agenda yang sudah dihapus dari Supabase Cloud
 * lalu gabungkan ke localStorage agar sinkron di semua perangkat (Laptop & HP).
 */
export async function syncTombstonesFromCloud(): Promise<void> {
  try {
    const { data } = await (supabase.from('events') as any)
      .select('location_name')
      .eq('qr_token', CLOUD_TOMBSTONES_QR_TOKEN)
      .maybeSingle();

    if (data?.location_name) {
      const parsed = JSON.parse(data.location_name);
      if (Array.isArray(parsed?.attendances)) {
        const rawLocal = localStorage.getItem(DELETED_ATTENDANCES_KEY);
        const localArr: string[] = rawLocal ? JSON.parse(rawLocal) : [];
        const merged = Array.from(new Set([...localArr, ...parsed.attendances]));
        localStorage.setItem(DELETED_ATTENDANCES_KEY, JSON.stringify(merged));
      }
      if (Array.isArray(parsed?.events)) {
        const rawLocalEv = localStorage.getItem(DELETED_EVENTS_KEY);
        const localEvArr: string[] = rawLocalEv ? JSON.parse(rawLocalEv) : [];
        const mergedEv = Array.from(new Set([...localEvArr, ...parsed.events]));
        localStorage.setItem(DELETED_EVENTS_KEY, JSON.stringify(mergedEv));
      }
    }
  } catch {}
}

/**
 * Simpan daftar ID presensi & agenda yang dihapus ke Supabase Cloud
 */
export async function pushTombstonesToCloud(): Promise<void> {
  try {
    const rawAtt = localStorage.getItem(DELETED_ATTENDANCES_KEY);
    const rawEv = localStorage.getItem(DELETED_EVENTS_KEY);
    const attendances: string[] = rawAtt ? JSON.parse(rawAtt) : [];
    const events: string[] = rawEv ? JSON.parse(rawEv) : [];

    // Merge dengan cloud terlebih dahulu agar tidak menimpa penghapusan dari perangkat lain
    const { data: existing } = await (supabase.from('events') as any)
      .select('id, location_name')
      .eq('qr_token', CLOUD_TOMBSTONES_QR_TOKEN)
      .maybeSingle();

    let cloudAtt: string[] = [];
    let cloudEv: string[] = [];
    if (existing?.location_name) {
      try {
        const parsed = JSON.parse(existing.location_name);
        if (Array.isArray(parsed?.attendances)) cloudAtt = parsed.attendances;
        if (Array.isArray(parsed?.events)) cloudEv = parsed.events;
      } catch {}
    }

    const mergedPayload = JSON.stringify({
      attendances: Array.from(new Set([...cloudAtt, ...attendances])).slice(-500),
      events: Array.from(new Set([...cloudEv, ...events])).slice(-200),
    });

    if (existing?.id) {
      await (supabase.from('events') as any)
        .update({ location_name: mergedPayload, is_active: false })
        .eq('id', existing.id);
    } else {
      await (supabase.from('events') as any).insert({
        title: '[SYSTEM] Sync Tombstones',
        category: 'mubes-system',
        event_date: new Date().toISOString(),
        points: 0,
        qr_token: CLOUD_TOMBSTONES_QR_TOKEN,
        is_active: false,
        require_location: false,
        location_name: mergedPayload,
      });
    }
  } catch {}
}

/**
 * Hapus penanda tombstone saat presensi untuk (user/npm, eventId) dicatat ulang
 */
export function clearAttendanceTombstone(
  attendanceId?: string,
  eventId?: string,
  userId?: string,
  npm?: string
): void {
  try {
    const rawDel = localStorage.getItem(DELETED_ATTENDANCES_KEY);
    if (!rawDel) return;
    const delList: string[] = JSON.parse(rawDel);
    const cleanNpm = normalizeStudentId(npm);
    const toRemove = new Set<string>();
    if (attendanceId) toRemove.add(attendanceId);
    if (eventId && cleanNpm) toRemove.add(`${cleanNpm}::${eventId}`);
    if (eventId && userId) toRemove.add(`${userId}::${eventId}`);
    const next = delList.filter((entry) => !toRemove.has(entry));
    if (next.length !== delList.length) {
      localStorage.setItem(DELETED_ATTENDANCES_KEY, JSON.stringify(next));
      pushTombstonesToCloud().catch(() => {});
    }
  } catch {}
}

/**
 * Simpan atau buat kegiatan baru (Supabase + Local Fallback + Broadcast Event)
 */
export async function saveOrUpdateEvent(eventPayload: Partial<EventType> & { id?: string }): Promise<{
  event: EventType;
  source: 'database' | 'local';
}> {
  const eventId = eventPayload.id || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const fullEvent: EventType = {
    id: eventId,
    title: eventPayload.title || 'Agenda Baru',
    category: eventPayload.category || 'Proker',
    event_date: eventPayload.event_date || new Date().toISOString(),
    points: Number(eventPayload.points || 100),
    qr_token: (eventPayload.qr_token || 'TOKEN').toUpperCase(),
    is_active: eventPayload.is_active ?? true,
    require_location: eventPayload.require_location ?? false,
    location_name: eventPayload.location_name?.trim() || 'Kampus Universitas Majalengka',
    target_lat: eventPayload.target_lat ?? -6.8362,
    target_lng: eventPayload.target_lng ?? 108.2275,
    radius_meters: eventPayload.radius_meters ?? 250,
    created_by: eventPayload.created_by || null,
    created_at: new Date().toISOString(),
  };

  // 1. Simpan ke local overrides agar instan & tidak pernah hilang
  try {
    const raw = localStorage.getItem(EVENTS_OVERRIDES_KEY);
    const overrides = raw ? JSON.parse(raw) : {};
    overrides[eventId] = fullEvent;
    localStorage.setItem(EVENTS_OVERRIDES_KEY, JSON.stringify(overrides));

    // Pastikan tidak ada di daftar deleted
    const rawDel = localStorage.getItem(DELETED_EVENTS_KEY);
    if (rawDel) {
      const delList = JSON.parse(rawDel);
      const filtered = delList.filter((id: string) => id !== eventId);
      localStorage.setItem(DELETED_EVENTS_KEY, JSON.stringify(filtered));
    }
  } catch (e) {
    console.warn('Gagal menyimpan event overrides:', e);
  }

  // 3. Simpan ke Database Supabase jika memungkinkan
  let savedEvent = fullEvent;
  let source: 'database' | 'local' = 'local';

  try {
    // Siapkan payload bersih tanpa foreign key yang bisa memicu RLS violation
    const dbPayload: any = {
      title: fullEvent.title,
      category: fullEvent.category,
      event_date: fullEvent.event_date,
      points: fullEvent.points,
      qr_token: fullEvent.qr_token,
      is_active: fullEvent.is_active,
      require_location: fullEvent.require_location,
      location_name: fullEvent.location_name,
      target_lat: fullEvent.target_lat,
      target_lng: fullEvent.target_lng,
      radius_meters: fullEvent.radius_meters,
    };

    const runSave = async (payloadToSend: any) => {
      if (eventPayload.id) {
        const updateRes = await (supabase.from('events') as any)
          .update(payloadToSend)
          .eq('id', eventPayload.id)
          .select()
          .maybeSingle();
        if (!updateRes.error && updateRes.data) return updateRes;
        if (eventPayload.id.startsWith('evt-') || eventPayload.id.startsWith('demo-')) {
          return (supabase.from('events') as any)
            .insert(payloadToSend)
            .select()
            .maybeSingle();
        }
        return updateRes;
      }
      return (supabase.from('events') as any)
        .insert(payloadToSend)
        .select()
        .maybeSingle();
    };

    let { data, error } = await runSave(dbPayload);
    if (error && String(error.message || '').toLowerCase().includes('location_name')) {
      const { location_name: _omit, ...fallbackPayload } = dbPayload;
      const retryRes = await runSave(fallbackPayload);
      data = retryRes.data;
      error = retryRes.error;
    }

    if (!error && data) {
      savedEvent = { ...data, location_name: data.location_name || fullEvent.location_name } as EventType;
      source = 'database';
      if (!eventPayload.id || eventPayload.id.startsWith('evt-') || eventPayload.id.startsWith('demo-')) {
        const raw = localStorage.getItem(EVENTS_OVERRIDES_KEY);
        const overrides = raw ? JSON.parse(raw) : {};
        delete overrides[eventId];
        overrides[savedEvent.id] = savedEvent;
        localStorage.setItem(EVENTS_OVERRIDES_KEY, JSON.stringify(overrides));
      } else {
        const raw = localStorage.getItem(EVENTS_OVERRIDES_KEY);
        const overrides = raw ? JSON.parse(raw) : {};
        overrides[savedEvent.id] = savedEvent;
        localStorage.setItem(EVENTS_OVERRIDES_KEY, JSON.stringify(overrides));
      }
    }
  } catch (err) {
    console.warn('Catatan database saat menyimpan event (menggunakan penyimpanan lokal):', err);
  }

  // 4. Sinkronkan bobot poin terbaru ke seluruh catatan presensi lokal (simak_all_attendances & simak_attendances_*)
  // agar perubahan poin acara (mis. 50 -> 100) langsung memengaruhi semua anggota yang sudah presensi
  try {
    const targetTitleLower = String(savedEvent.title || '').trim().toLowerCase();
    const oldTitleLower = String(eventPayload.title || '').trim().toLowerCase();
    const newPoints = Number(savedEvent.points || 0);
    const affectedUsers = new Map<string, { userId?: string; npm?: string; delta: number }>();
    const countedAttendanceIds = new Set<string>();

    const syncList = (arr: any[]) => {
      let changed = false;
      const updated = arr.map((att: any) => {
        if (!att || String(att.event_id || '').startsWith('bph-nilai-')) return att;
        const attTitleLower = String(att.event_title || '').trim().toLowerCase();
        const isMatch =
          att.event_id === savedEvent.id ||
          att.event_id === eventId ||
          (targetTitleLower && attTitleLower === targetTitleLower) ||
          (oldTitleLower && attTitleLower === oldTitleLower);
        if (!isMatch) return att;
        if (att.status === 'hadir' || att.status === 'delegasi') {
          const oldPoints = Number(att.event_points);
          const delta = Number.isFinite(oldPoints) ? newPoints - oldPoints : 0;
          const attKey = String(att.id || `${att.user_id || att.npm || att.nim || ''}::${savedEvent.id}`);
          if (delta !== 0 && !countedAttendanceIds.has(attKey)) {
            countedAttendanceIds.add(attKey);
            const userId = att.user_id ? String(att.user_id) : undefined;
            const npm = normalizeStudentId(att.npm || att.nim || att.member_npm || '');
            const userKey = npm || userId;
            if (userKey) {
              const prev = affectedUsers.get(userKey) || { userId, npm, delta: 0 };
              prev.userId = prev.userId || userId;
              prev.npm = prev.npm || npm;
              prev.delta += delta;
              affectedUsers.set(userKey, prev);
            }
          }
          if (Number(att.event_points) !== newPoints || att.event_title !== savedEvent.title) {
            changed = true;
            return {
              ...att,
              event_points: newPoints,
              event_title: savedEvent.title,
            };
          }
        }
        return att;
      });
      return { updated, changed };
    };

    const rawAll = localStorage.getItem('simak_all_attendances');
    if (rawAll) {
      const parsedAll = JSON.parse(rawAll);
      if (Array.isArray(parsedAll)) {
        const { updated, changed } = syncList(parsedAll);
        if (changed) localStorage.setItem('simak_all_attendances', JSON.stringify(updated));
      }
    }

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('simak_attendances_')) {
        const rawUserAtt = localStorage.getItem(key);
        if (!rawUserAtt) continue;
        const parsedUserAtt = JSON.parse(rawUserAtt);
        if (Array.isArray(parsedUserAtt)) {
          const { updated, changed } = syncList(parsedUserAtt);
          if (changed) localStorage.setItem(key, JSON.stringify(updated));
        }
      }
    }

    // 5. Sesuaikan total poin evaluasi, override, dan cache leaderboard milik seluruh peserta terdampak
    // agar kartu evaluasi/rapor anggota tidak tertahan di poin lama (mis. 50 -> 100)
    if (affectedUsers.size > 0) {
      const rawOv = localStorage.getItem('simak_evaluations_overrides');
      const ovMap: Record<string, any> = rawOv ? JSON.parse(rawOv) : {};
      const rawLb = localStorage.getItem('simak_leaderboard_cache');
      const lbList: any[] = rawLb ? JSON.parse(rawLb) : [];
      let ovChanged = false;
      let lbChanged = false;
      const updatedEvaluations: any[] = [];

      affectedUsers.forEach(({ userId, npm, delta }) => {
        const keys = Array.from(new Set([userId, npm].filter(Boolean))) as string[];
        const existing =
          keys.map((k) => ovMap[k]).find(Boolean) ||
          keys.map((k) => {
            try {
              const raw = localStorage.getItem(`simak_eval_${k}`);
              return raw ? JSON.parse(raw) : null;
            } catch {
              return null;
            }
          }).find(Boolean);
        if (!existing) return;

        const nextPoints = Math.max(0, Number(existing.total_points || 0) + delta);
        const nextPredicate = computeEvaluationPredicate(
          nextPoints,
          Number(existing.attendance_percentage ?? 0)
        );
        const nextEval = {
          ...existing,
          total_points: nextPoints,
          predicate: nextPredicate,
        };

        keys.forEach((k) => {
          ovMap[k] = nextEval;
          try {
            localStorage.setItem(`simak_eval_${k}`, JSON.stringify(nextEval));
          } catch {}
        });
        ovChanged = true;
        updatedEvaluations.push(nextEval);

        const idx = lbList.findIndex(
          (m: any) =>
            (userId && m.user_id === userId) ||
            (npm && normalizeStudentId(m.npm || m.nim) === npm)
        );
        if (idx >= 0) {
          lbList[idx] = { ...lbList[idx], ...nextEval };
          lbChanged = true;
        }
      });

      if (ovChanged) {
        localStorage.setItem('simak_evaluations_overrides', JSON.stringify(ovMap));
      }
      if (lbChanged) {
        lbList.sort((a: any, b: any) => (b.total_points || 0) - (a.total_points || 0));
        localStorage.setItem('simak_leaderboard_cache', JSON.stringify(lbList));
      }
      updatedEvaluations.forEach((ev) => {
        try {
          window.dispatchEvent(new CustomEvent('simak_evaluations_sync', { detail: ev }));
        } catch {}
      });
      if (lbChanged) {
        try {
          window.dispatchEvent(new CustomEvent('simak_leaderboard_sync', { detail: lbList }));
        } catch {}
      }
    }

    window.dispatchEvent(
      new CustomEvent('simak_attendance_sync', {
        detail: { eventId: savedEvent.id, points: savedEvent.points },
      })
    );
  } catch {}

  // 6. Broadcast ke seluruh tab / halaman React aktif & P2P Mesh Realtime setelah cache & evaluasi tersinkron
  try {
    window.dispatchEvent(
      new CustomEvent('simak_event_sync', {
        detail: savedEvent,
      })
    );
    broadcastEventMutated(savedEvent);
  } catch {}

  return { event: savedEvent, source };
}

/**
 * Hapus agenda kegiatan
 */
export async function deleteEventPermanently(eventId: string): Promise<boolean> {
  // 1. Catat ke deleted events agar tidak muncul lagi dari database
  try {
    const rawDel = localStorage.getItem(DELETED_EVENTS_KEY);
    const delList = rawDel ? JSON.parse(rawDel) : [];
    if (!delList.includes(eventId)) {
      delList.push(eventId);
      localStorage.setItem(DELETED_EVENTS_KEY, JSON.stringify(delList));
    }

    const raw = localStorage.getItem(EVENTS_OVERRIDES_KEY);
    if (raw) {
      const overrides = JSON.parse(raw);
      delete overrides[eventId];
      localStorage.setItem(EVENTS_OVERRIDES_KEY, JSON.stringify(overrides));
    }
  } catch {}

  // 2. Broadcast ke semua komponen & P2P Mesh Realtime
  try {
    window.dispatchEvent(
      new CustomEvent('simak_event_deleted', {
        detail: { id: eventId },
      })
    );
    broadcastEventDeleted(eventId);
  } catch {}

  // 3. Hapus dari Supabase & sinkronkan tombstone ke Cloud agar HP ikut terhapus
  try {
    await supabase.from('events').delete().eq('id', eventId);
  } catch {}
  pushTombstonesToCloud().catch(() => {});

  return true;
}

/**
 * HAPUS PRESENSI PESERTA (Perbaikan Bug "Sukses tapi Data Masih Ada")
 * Menghapus dari Supabase, daftar blacklist lokal, simak_all_attendances, dan sesi user.
 */
export async function deleteAttendanceRecord(
  attendanceId: string,
  eventId?: string,
  memberInfo?: { userId?: string; npm?: string; points?: number }
): Promise<boolean> {
  const targetUserId = memberInfo?.userId;
  const targetNpm = normalizeStudentId(memberInfo?.npm);
  const deductionPoints = Number(memberInfo?.points || 0);

  // 1. Masukkan ke Blacklist Hapus (by ID + pasangan NPM/UserID::EventID) agar tidak muncul lagi di perangkat manapun
  try {
    const rawDel = localStorage.getItem(DELETED_ATTENDANCES_KEY);
    const delList: string[] = rawDel ? JSON.parse(rawDel) : [];
    const keysToAdd = [attendanceId];
    if (eventId && targetNpm) keysToAdd.push(`${targetNpm}::${eventId}`);
    if (eventId && targetUserId) keysToAdd.push(`${targetUserId}::${eventId}`);
    let added = false;
    for (const k of keysToAdd) {
      if (k && !delList.includes(k)) {
        delList.push(k);
        added = true;
      }
    }
    if (added) {
      localStorage.setItem(DELETED_ATTENDANCES_KEY, JSON.stringify(delList));
    }
  } catch {}

  // 2. Bersihkan dari simak_all_attendances
  try {
    const rawAll = localStorage.getItem(ALL_ATTENDANCES_KEY);
    if (rawAll) {
      const allList = JSON.parse(rawAll);
      const filtered = allList.filter(
        (item: any) =>
          item.id !== attendanceId &&
          !(eventId && (item.event_id === eventId || item.eventId === eventId) &&
            ((targetUserId && item.user_id === targetUserId) ||
             (targetNpm && normalizeStudentId(item.npm || item.nim) === targetNpm)))
      );
      localStorage.setItem(ALL_ATTENDANCES_KEY, JSON.stringify(filtered));
    }
  } catch {}

  // 3. Bersihkan dari penyimpanan per-user di localStorage
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('simak_attendances_')) {
        const rawUserAtt = localStorage.getItem(key);
        if (rawUserAtt) {
          const userAttList = JSON.parse(rawUserAtt);
          const filtered = userAttList.filter(
            (item: any) =>
              item.id !== attendanceId &&
              !(eventId && (item.event_id === eventId || item.eventId === eventId))
          );
          localStorage.setItem(key, JSON.stringify(filtered));
        }
      }
    }
  } catch {}

  // 4. Update dan kurangi evaluasi poin serta total_hadir anggota
  let updatedEval: any = null;
  try {
    const rawOv = localStorage.getItem('simak_evaluations_overrides');
    const ovMap = rawOv ? JSON.parse(rawOv) : {};

    const findKey = targetNpm || targetUserId;
    let currentEval = findKey ? ovMap[findKey] : null;
    if (!currentEval && targetUserId) {
      const rawUser = localStorage.getItem(`simak_eval_${targetUserId}`);
      if (rawUser) currentEval = JSON.parse(rawUser);
    }
    if (!currentEval && targetNpm) {
      const rawNpm = localStorage.getItem(`simak_eval_${targetNpm}`);
      if (rawNpm) currentEval = JSON.parse(rawNpm);
    }

    if (currentEval) {
      const nextPts = Math.max(0, (currentEval.total_points || 0) - (deductionPoints > 0 ? deductionPoints : 100));
      const nextHadir = Math.max(0, (currentEval.total_hadir || 1) - 1);
      const nextPredicate = computeEvaluationPredicate(nextPts, Number(currentEval.attendance_percentage ?? 0));

      updatedEval = {
        ...currentEval,
        total_points: nextPts,
        total_hadir: nextHadir,
        predicate: nextPredicate,
      };

      if (targetUserId) {
        ovMap[targetUserId] = updatedEval;
        localStorage.setItem(`simak_eval_${targetUserId}`, JSON.stringify(updatedEval));
      }
      if (targetNpm) {
        ovMap[targetNpm] = updatedEval;
        localStorage.setItem(`simak_eval_${targetNpm}`, JSON.stringify(updatedEval));
      }
      localStorage.setItem('simak_evaluations_overrides', JSON.stringify(ovMap));

      // Update cache leaderboard
      const rawLb = localStorage.getItem('simak_leaderboard_cache');
      if (rawLb) {
        let lbList = JSON.parse(rawLb);
        const idx = lbList.findIndex(
          (m: any) =>
            (targetUserId && m.user_id === targetUserId) ||
            (targetNpm && normalizeStudentId(m.npm || m.nim) === targetNpm)
        );
        if (idx >= 0) {
          lbList[idx] = { ...lbList[idx], ...updatedEval };
          lbList.sort((a: any, b: any) => (b.total_points || 0) - (a.total_points || 0));
          localStorage.setItem('simak_leaderboard_cache', JSON.stringify(lbList));
        }
      }
    }
  } catch (err) {
    console.warn('Gagal memperbarui evaluasi lokal saat hapus presensi:', err);
  }

  // 5. Broadcast Event Hapus ke seluruh komponen React & P2P Mesh Realtime
  try {
    window.dispatchEvent(
      new CustomEvent('simak_attendance_deleted', {
        detail: {
          id: attendanceId,
          eventId,
          userId: targetUserId,
          npm: targetNpm,
          deductionPoints,
          evaluation: updatedEval,
        },
      })
    );
    broadcastAttendanceDeleted(attendanceId, eventId, {
      userId: targetUserId,
      npm: targetNpm,
      deductionPoints,
      evaluation: updatedEval,
    });
  } catch {}

  // 6. Eksekusi Hapus di Database Supabase (by UUID id atau kombinasi user_id + event_id)
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attendanceId);
    if (isUuid) {
      const { error } = await supabase.from('attendances').delete().eq('id', attendanceId);
      if (error) {
        console.warn('Catatan hapus database Supabase (by id):', error.message);
      }
    }
    if (targetUserId && eventId) {
      const { error: pairErr } = await supabase
        .from('attendances')
        .delete()
        .eq('user_id', targetUserId)
        .eq('event_id', eventId);
      if (pairErr) {
        console.warn('Catatan hapus database Supabase (by user+event):', pairErr.message);
      }
    }

    // Sinkronkan pengurangan poin & kehadiran ke member_evaluations Supabase Cloud
    if (updatedEval && (targetUserId || targetNpm)) {
      const evalUpdatePayload = {
        total_points: updatedEval.total_points,
        total_hadir: updatedEval.total_hadir,
        predicate: updatedEval.predicate,
      };
      if (targetUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId)) {
        await (supabase.from('member_evaluations') as any)
          .update(evalUpdatePayload)
          .eq('user_id', targetUserId);
      } else if (targetNpm) {
        await (supabase.from('member_evaluations') as any)
          .update(evalUpdatePayload)
          .or(identityFilter(['npm', targetNpm], ['nim', targetNpm]));
      }
    }
  } catch (err: any) {
    console.warn('Gagal menghubungi database saat menghapus presensi:', err?.message);
  }

  // 7. Sinkronkan daftar hapus ke Supabase Cloud agar perangkat HP/lainnya langsung ikut terhapus
  await pushTombstonesToCloud();

  return true;
}

/**
 * Filter daftar presensi agar tidak menyertakan data yang sudah dihapus
 * (baik berdasarkan ID, pasangan NPM/UserID::EventID, maupun event yang sudah dihapus)
 */
export function filterDeletedAttendances<T extends { id: string }>(list: T[]): T[] {
  try {
    const rawDel = localStorage.getItem(DELETED_ATTENDANCES_KEY);
    const rawDelEv = localStorage.getItem(DELETED_EVENTS_KEY);
    const delList: string[] = rawDel ? JSON.parse(rawDel) : [];
    const delEvList: string[] = rawDelEv ? JSON.parse(rawDelEv) : [];
    if ((!Array.isArray(delList) || delList.length === 0) && (!Array.isArray(delEvList) || delEvList.length === 0)) {
      return list;
    }
    const delSet = new Set(Array.isArray(delList) ? delList : []);
    const delEvSet = new Set(Array.isArray(delEvList) ? delEvList : []);
    return list.filter((item: any) => {
      if (!item) return false;
      if (delSet.has(item.id)) return false;
      const evId = item.event_id || item.eventId;
      if (evId && delEvSet.has(evId)) return false;
      const itemNpm = normalizeStudentId(item.npm || item.nim || item.member_npm);
      if (evId && itemNpm && delSet.has(`${itemNpm}::${evId}`)) return false;
      if (evId && item.user_id && delSet.has(`${item.user_id}::${evId}`)) return false;
      return true;
    });
  } catch {
    return list;
  }
}

export function deduplicateEvents(events: EventType[]): EventType[] {
  const seenIds = new Set<string>();
  const seenTokens = new Set<string>();
  const seenTitles = new Set<string>();
  const result: EventType[] = [];

  for (const ev of events) {
    if (!ev) continue;
    const id = String(ev.id || '').trim();
    const token = String(ev.qr_token || '').trim().toUpperCase();
    const title = String(ev.title || '').trim().toLowerCase();

    if (id && seenIds.has(id)) continue;
    if (token && seenTokens.has(token)) continue;
    if (title && seenTitles.has(title)) continue;

    if (id) seenIds.add(id);
    if (token) seenTokens.add(token);
    if (title) seenTitles.add(title);
    result.push(ev);
  }
  return result;
}

/**
 * Filter daftar event agar tidak menyertakan agenda yang sudah dihapus
 */
export function filterDeletedEvents(events: EventType[]): EventType[] {
  try {
    const rawDel = localStorage.getItem(DELETED_EVENTS_KEY);
    if (!rawDel) return deduplicateEvents(events);
    const delList: string[] = JSON.parse(rawDel);
    if (!Array.isArray(delList) || delList.length === 0) return deduplicateEvents(events);
    const delSet = new Set(delList);
    return deduplicateEvents(events.filter((e) => !delSet.has(e.id)));
  } catch {
    return deduplicateEvents(events);
  }
}

/**
 * Toggle status aktif/kunci sesi presensi agenda (Persisten di Supabase & Local Overrides)
 */
export async function toggleEventLock(eventId: string, nextStatus: boolean): Promise<void> {
  // 1. Simpan ke local overrides agar instan & tidak pernah hilang saat refresh
  try {
    const raw = localStorage.getItem(EVENTS_OVERRIDES_KEY);
    const overrides = raw ? JSON.parse(raw) : {};
    overrides[eventId] = {
      ...(overrides[eventId] || {}),
      id: eventId,
      is_active: nextStatus,
    };
    localStorage.setItem(EVENTS_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch (e) {
    console.warn('Gagal menyimpan status kunci event ke cache lokal:', e);
  }

    // 2. Broadcast ke seluruh tab / komponen React aktif & Cloud Mesh
  try {
    window.dispatchEvent(
      new CustomEvent('simak_event_lock_sync', {
        detail: { eventId, is_active: nextStatus },
      })
    );
    toggleEventLockCloud(eventId, nextStatus);
    const raw = localStorage.getItem(EVENTS_OVERRIDES_KEY);
    if (raw) {
      const ov = JSON.parse(raw);
      if (ov[eventId]) {
        broadcastEventMutated(ov[eventId]);
      }
    }
  } catch {}

  // 3. Update ke Supabase database jika terhubung
  try {
    await (supabase.from('events') as any).update({ is_active: nextStatus }).eq('id', eventId);
  } catch (err) {
    console.warn('Supabase event lock update note:', err);
  }
}
