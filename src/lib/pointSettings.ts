/**
 * SIMAK GENBI Point Configuration & Override Manager
 * Mengatur bobot poin presensi kegiatan biasa, presensi tugas delegasi Bank Indonesia,
 * serta penyesuaian langsung total poin anggota oleh Super Admin.
 */

import { supabase } from './supabase';
import { recordAuditLog } from './auditLog';
import { normalizeStudentId } from './memberSync';
import { broadcastAttendanceRecorded, broadcastPointSettingsMutated } from './meshSync';
import { sanitizeMemberIdentity } from './attendanceSync';
import { computeEvaluationPredicate } from './evaluationRules';

const SETTINGS_KEY = 'simak_point_settings';
const DEFAULT_DELEGASI_POINTS = 100;
const DEFAULT_EVENT_POINTS = 100;
const DEFAULT_IZIN_SAKIT_POINTS = 30;
const CLOUD_SETTINGS_QR_TOKEN = 'SIMAK_POINT_SETTINGS_V1';
const CLOUD_SETTINGS_TITLE_PREFIX = 'SIMAK_POINT_SETTINGS_V1|';

function clampPoints(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(100, Math.round(num)));
}

function serializeCloudPointSettings(settings: PointSettings): string {
  return (
    CLOUD_SETTINGS_TITLE_PREFIX +
    JSON.stringify({
      delegasiPoints: settings.delegasiPoints,
      defaultEventPoints: settings.defaultEventPoints,
      izinSakitPoints: settings.izinSakitPoints ?? DEFAULT_IZIN_SAKIT_POINTS,
      updatedAt: settings.updatedAt,
      updatedBy: settings.updatedBy,
    })
  );
}

function parseCloudPointSettings(data: any): PointSettings | null {
  if (!data) return null;
  const title = String(data.title || '');
  if (title.startsWith(CLOUD_SETTINGS_TITLE_PREFIX)) {
    try {
      const parsed = JSON.parse(title.slice(CLOUD_SETTINGS_TITLE_PREFIX.length));
      return {
        delegasiPoints: clampPoints(
          parsed.delegasiPoints ?? data.points,
          DEFAULT_DELEGASI_POINTS
        ),
        defaultEventPoints: clampPoints(
          parsed.defaultEventPoints ?? data.radius_meters,
          DEFAULT_EVENT_POINTS
        ),
        izinSakitPoints: clampPoints(
          parsed.izinSakitPoints,
          DEFAULT_IZIN_SAKIT_POINTS
        ),
        updatedAt: parsed.updatedAt,
        updatedBy: parsed.updatedBy,
      };
    } catch {}
  }

  if (typeof data.points === 'number') {
    const rawDelegasi = Number(data.points || DEFAULT_DELEGASI_POINTS);
    const rawEvent = Number(data.radius_meters || DEFAULT_EVENT_POINTS);
    // Abaikan setelan lama pra-BPH (< 50 poin) agar standar lama tidak menimpa setelan lokal
    if (rawDelegasi < 50 && rawEvent < 50) return null;
    return {
      delegasiPoints: clampPoints(rawDelegasi, DEFAULT_DELEGASI_POINTS),
      defaultEventPoints: clampPoints(rawEvent, DEFAULT_EVENT_POINTS),
      izinSakitPoints: DEFAULT_IZIN_SAKIT_POINTS,
      updatedAt: data.created_at || undefined,
    };
  }
  return null;
}

export interface PointSettings {
  delegasiPoints: number; // standar BPH: 100
  defaultEventPoints: number; // standar BPH: 100
  izinSakitPoints?: number; // standar BPH: 30
  updatedAt?: string;
  updatedBy?: string;
}

/**
 * Sinkronkan setelan poin dari Supabase Cloud agar seragam di Laptop, HP, dan Lab
 */
export async function syncPointSettingsFromCloud(): Promise<PointSettings> {
  const local = getPointSettings();
  try {
    const { data } = await (supabase.from('events') as any)
      .select('title, points, radius_meters, created_at')
      .eq('qr_token', CLOUD_SETTINGS_QR_TOKEN)
      .maybeSingle();

    const cloudSettings = parseCloudPointSettings(data);
    if (cloudSettings) {
      const localTime = Date.parse(local.updatedAt || '') || 0;
      const cloudTime =
        Date.parse(cloudSettings.updatedAt || '') ||
        Date.parse(String(data?.created_at || '')) ||
        0;
      const cloudIsEncoded = String(data?.title || '').startsWith(CLOUD_SETTINGS_TITLE_PREFIX);
      if (cloudIsEncoded && localTime > cloudTime) {
        return local;
      }
      if (cloudIsEncoded) {
        cloudSettings.updatedAt = new Date(cloudTime || Date.now()).toISOString();
      }
      const sameValues =
        local.delegasiPoints === cloudSettings.delegasiPoints &&
        local.defaultEventPoints === cloudSettings.defaultEventPoints &&
        (local.izinSakitPoints ?? DEFAULT_IZIN_SAKIT_POINTS) ===
          (cloudSettings.izinSakitPoints ?? DEFAULT_IZIN_SAKIT_POINTS);
      if (sameValues) return local;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(cloudSettings));
      window.dispatchEvent(
        new CustomEvent('simak_point_settings_updated', { detail: cloudSettings })
      );
      return cloudSettings;
    }
  } catch {}
  return local;
}

/**
 * Mengambil setelan poin saat ini
 */
export function getPointSettings(): PointSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        delegasiPoints: Number.isFinite(Number(parsed.delegasiPoints))
          ? Number(parsed.delegasiPoints)
          : DEFAULT_DELEGASI_POINTS,
        defaultEventPoints: Number.isFinite(Number(parsed.defaultEventPoints))
          ? Number(parsed.defaultEventPoints)
          : DEFAULT_EVENT_POINTS,
        izinSakitPoints: Number.isFinite(Number(parsed.izinSakitPoints))
          ? Number(parsed.izinSakitPoints)
          : DEFAULT_IZIN_SAKIT_POINTS,
        updatedAt: parsed.updatedAt,
        updatedBy: parsed.updatedBy,
      };
    }
  } catch {}
  return {
    delegasiPoints: DEFAULT_DELEGASI_POINTS,
    defaultEventPoints: DEFAULT_EVENT_POINTS,
    izinSakitPoints: DEFAULT_IZIN_SAKIT_POINTS,
  };
}

/**
 * Menyimpan setelan poin baru oleh Super Admin
 */
export async function savePointSettings(
  settings: Partial<PointSettings>,
  actorName = 'Super Admin'
): Promise<PointSettings> {
  const current = getPointSettings();
  const next: PointSettings = {
    delegasiPoints: clampPoints(settings.delegasiPoints ?? current.delegasiPoints, current.delegasiPoints),
    defaultEventPoints: clampPoints(
      settings.defaultEventPoints ?? current.defaultEventPoints,
      current.defaultEventPoints
    ),
    izinSakitPoints: clampPoints(
      settings.izinSakitPoints ?? current.izinSakitPoints ?? DEFAULT_IZIN_SAKIT_POINTS,
      current.izinSakitPoints ?? DEFAULT_IZIN_SAKIT_POINTS
    ),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };

  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('simak_point_settings_updated', { detail: next }));
    // Broadcast realtime P2P ke seluruh perangkat mobile & desktop aktif
    try {
      broadcastPointSettingsMutated(next);
    } catch {}
    // Simpan juga ke Supabase Cloud agar tersinkron ke semua perangkat
    try {
      const cloudTitle = serializeCloudPointSettings(next);
      const { data: existing } = await (supabase.from('events') as any)
        .select('id')
        .eq('qr_token', CLOUD_SETTINGS_QR_TOKEN)
        .maybeSingle();
      if (existing?.id) {
        await (supabase.from('events') as any)
          .update({
            title: cloudTitle,
            points: next.delegasiPoints,
            radius_meters: next.defaultEventPoints,
          })
          .eq('id', existing.id);
      } else {
        await (supabase.from('events') as any).insert({
          title: cloudTitle,
          category: 'mubes-system',
          event_date: new Date().toISOString(),
          points: next.delegasiPoints,
          radius_meters: next.defaultEventPoints,
          qr_token: CLOUD_SETTINGS_QR_TOKEN,
          is_active: false,
          require_location: false,
        });
      }
    } catch {}
    recordAuditLog({
      actorName,
      actorRole: 'Super Admin',
      actionType: 'SETTINGS_UPDATE',
      target: 'Bobot Poin Presensi',
      description: `Mengubah bobot poin presensi: Hadir per Agenda = +${next.defaultEventPoints} Poin, Izin/Sakit = +${next.izinSakitPoints} Poin, Delegasi BI = +${next.delegasiPoints} Poin.`,
    });
  } catch {}

  return next;
}

/**
 * Memperbarui langsung total poin dan riwayat keaktifan anggota oleh Super Admin
 */
export async function updateMemberPointsDirectly(
  identifier: string,
  newTotalPoints: number,
  notes: string = 'Penyesuaian poin oleh Super Admin',
  actorName: string = 'Super Admin'
): Promise<{ success: boolean; message: string; updatedEval?: any }> {
  const cleanId = normalizeStudentId(identifier);
  if (!cleanId) {
    return { success: false, message: 'NPM / User ID tidak valid.' };
  }

  const cappedPoints = Math.max(0, Number(newTotalPoints));

  try {
    // 1. Ambil evaluasi eksisting dari localStorage
    const rawOv = localStorage.getItem('simak_evaluations_overrides');
    const ovMap = rawOv ? JSON.parse(rawOv) : {};
    let existingEval = ovMap[cleanId] || null;

    if (!existingEval) {
      try {
        const rawPersonal = localStorage.getItem(`simak_eval_${cleanId}`);
        if (rawPersonal) existingEval = JSON.parse(rawPersonal);
      } catch {}
    }

    const nextPredicate = computeEvaluationPredicate(cappedPoints, Number(existingEval?.attendance_percentage ?? 0));
    const updatedEval = sanitizeMemberIdentity({
      ...(existingEval || {}),
      user_id: existingEval?.user_id || cleanId,
      npm: cleanId,
      nim: cleanId,
      full_name: existingEval?.full_name || existingEval?.fullName || cleanId,
      division: existingEval?.division || 'Publikasi dan Sosialisasi',
      role: existingEval?.role || 'member',
      total_points: cappedPoints,
      predicate: nextPredicate,
      updated_at: new Date().toISOString(),
    });

    // 2. Simpan ke overrides lokal
    ovMap[cleanId] = updatedEval;
    if (updatedEval.user_id && updatedEval.user_id !== cleanId) {
      ovMap[updatedEval.user_id] = updatedEval;
    }
    localStorage.setItem('simak_evaluations_overrides', JSON.stringify(ovMap));
    localStorage.setItem(`simak_eval_${cleanId}`, JSON.stringify(updatedEval));
    if (updatedEval.user_id) {
      localStorage.setItem(`simak_eval_${updatedEval.user_id}`, JSON.stringify(updatedEval));
    }

    // 3. Update ke Leaderboard Cache
    try {
      const rawLb = localStorage.getItem('simak_leaderboard_cache');
      let lbList: any[] = rawLb ? JSON.parse(rawLb) : [];
      const idx = lbList.findIndex(
        (m) => normalizeStudentId(m.npm || m.nim) === cleanId || m.user_id === cleanId
      );
      if (idx >= 0) {
        lbList[idx] = { ...lbList[idx], ...updatedEval };
      } else {
        lbList.push(updatedEval);
      }
      lbList.sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
      localStorage.setItem('simak_leaderboard_cache', JSON.stringify(lbList));
      window.dispatchEvent(new CustomEvent('simak_leaderboard_sync', { detail: lbList }));
    } catch {}

    // 4. Update ke Database Supabase member_evaluations jika tabel terhubung
    try {
      await (supabase.from('member_evaluations') as any).upsert(
        {
          npm: cleanId,
          total_points: cappedPoints,
          predicate: nextPredicate,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'npm' }
      );
    } catch {}

    // 5. Broadcast ke seluruh tab & perangkat
    window.dispatchEvent(new CustomEvent('simak_evaluations_sync', { detail: updatedEval }));
    try {
      broadcastAttendanceRecorded(
        { id: `adj-${Date.now()}`, npm: cleanId, user_id: updatedEval.user_id, status: 'adjustment' },
        updatedEval
      );
    } catch {}

    // 6. Audit Trail
    recordAuditLog({
      actorName,
      actorRole: 'Super Admin',
      actionType: 'EVALUATION_OVERRIDE',
      target: `${cleanId} (${updatedEval.full_name})`,
      description: `Super Admin menyesuaikan poin menjadi ${cappedPoints} Poin (${nextPredicate}). Alasan: ${notes}.`,
    });

    return {
      success: true,
      message: `Poin untuk ${updatedEval.full_name} berhasil diubah menjadi ${cappedPoints} Poin!`,
      updatedEval,
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'Gagal memperbarui poin: ' + (err.message || 'Kesalahan sistem'),
    };
  }
}
