import type { SupabaseClient } from '@supabase/supabase-js';

type PasswordAuth = Pick<SupabaseClient['auth'], 'getUser' | 'signInWithPassword' | 'updateUser'>;

export const MIN_PASSWORD_LENGTH = 6;

export async function changeAccountPassword(
  auth: PasswordAuth,
  userId: string,
  current: string,
  next: string,
  confirmation: string,
  simulation: boolean,
) {
  const fail = (message: string) => ({ success: false, message });
  if (!current) return fail('Masukkan kata sandi saat ini.');
  if (!next.trim() || Array.from(next).length < MIN_PASSWORD_LENGTH)
    return fail('Kata sandi baru minimal 6 karakter.');
  if (next !== confirmation) return fail('Konfirmasi kata sandi tidak cocok.');
  if (current === next) return fail('Kata sandi baru harus berbeda dari kata sandi saat ini.');
  if (simulation) return fail('Mode simulasi. Kata sandi akun asli tidak diubah.');

  const invalidSession = 'Sesi akun tidak sesuai atau sudah berakhir. Silakan masuk kembali.';
  const unavailable = 'Tidak dapat memverifikasi akun. Periksa koneksi dan coba lagi.';
  const uncertain = 'Perubahan belum terkonfirmasi. Periksa koneksi dan coba masuk kembali sebelum mengulang.';
  let updating = false;
  try {
    const account = await auth.getUser();
    if (account.error) return fail(account.error.status === 0 ? unavailable : invalidSession);
    const user = account.data.user;
    if (!userId || !user?.email || user.id !== userId) return fail(invalidSession);

    // Verifikasi di server juga untuk proyek yang belum mewajibkan current_password.
    const verified = await auth.signInWithPassword({ email: user.email, password: current });
    if (verified.error) {
      if (verified.error.code === 'invalid_credentials') return fail('Kata sandi saat ini salah.');
      if (verified.error.status === 429) return fail('Terlalu banyak percobaan. Tunggu sebelum mencoba lagi.');
      return fail(unavailable);
    }
    if (verified.data.session?.user.id !== userId || verified.data.user?.id !== userId)
      return fail(invalidSession);

    updating = true;
    const result = await auth.updateUser({ password: next, current_password: current });
    if (result.error) {
      if (!result.error.status || result.error.status >= 500) return fail(uncertain);
      return fail('Kata sandi ditolak oleh Supabase. ' + result.error.message);
    }
    if (result.data.user?.id !== userId) return fail(uncertain);
    return { success: true, message: 'Kata sandi berhasil diubah. Gunakan kata sandi baru saat masuk kembali.' };
  } catch {
    return fail(updating ? uncertain : unavailable);
  }
}
