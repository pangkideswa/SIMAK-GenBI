import { supabase } from './supabase';

export const serverAttendanceEnabled = import.meta.env.VITE_SERVER_ATTENDANCE === 'true';

export async function submitServerAttendance(
  expectedUserId: string,
  token: string,
  latitude: number | null = null,
  longitude: number | null = null,
): Promise<{ alreadyRecorded: boolean }> {
  const cleanToken = token.trim();
  if (!cleanToken || cleanToken.length > 100) {
    throw new Error('Kode token tidak valid.');
  }
  if (!navigator.onLine) {
    throw new Error('Hubungkan perangkat ke internet untuk mencatat presensi.');
  }
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || session?.user.id !== expectedUserId) {
    throw new Error('Sesi akun tidak cocok. Masuk kembali untuk mencatat presensi.');
  }

  const { data, error } = await supabase.rpc('submit_attendance', {
    p_token: cleanToken,
    p_lat: latitude,
    p_lng: longitude,
  }).single();

  if (error) {
    const messages = new Set([
      'Akun tidak dapat mengikuti presensi.',
      'Token presensi tidak valid.',
      'Agenda ini sudah memiliki catatan presensi lain.',
      'Sesi presensi belum dibuka atau sudah ditutup.',
      'Akun tidak terdaftar untuk agenda ini.',
      'Lokasi presensi tidak valid.',
      'Lokasi berada di luar radius presensi.',
    ]);
    throw new Error(messages.has(error.message)
      ? error.message
      : 'Presensi belum dikonfirmasi server. Silakan coba lagi.');
  }
  const result = data as { attendance_id?: string; already_recorded?: boolean } | null;
  if (!result?.attendance_id || typeof result.already_recorded !== 'boolean') {
    throw new Error('Presensi belum dikonfirmasi server. Silakan coba lagi.');
  }
  return { alreadyRecorded: result.already_recorded };
}
