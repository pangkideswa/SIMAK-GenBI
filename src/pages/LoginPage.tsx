import { useSimakTheme } from '../components/SimakTheme';
import { SoftDialog } from '../components/SoftDialog';
import { tiltHandlers } from '../components/tiltHandlers';
import React, { useState, useEffect } from 'react';
import {
  IdCard,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Mail,
  AlertCircle,
  CheckCircle2,
  X,
  KeyRound,
  Sun,
  Moon,
  MessageCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { sanitizeMemberIdentity } from '../lib/attendanceSync';
import { checkRateLimit, recordFailedAttempt, resetRateLimit } from '../lib/rateLimiter';
import { SatelliteLoader } from '../components/SatelliteLoader';
import { LoginBackdrop } from '../components/LoginBackdrop';
import './LoginPage.css';
import { Footer } from '../components/Footer';
import { PwaInstallBanner } from '../components/PwaInstallBanner';
import type { Division, Role } from '../types/database';

const loginTilt = tiltHandlers();

interface LoginPageProps {
  onLoginSuccess: (userProfile: {
    id: string;
    npm: string;
    nim?: string;
    fullName: string;
    division: string;
    role: Role;
  }) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [themeMode, setThemeMode] = useSimakTheme();

  // Form State Login (Tanpa Hardcoded Dummy)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Form State Register
  const [regNpm, setRegNpm] = useState('');
  const [fullName, setFullName] = useState('');
  const [regDivision, setRegDivision] = useState<Division>('Publikasi dan Sosialisasi');
  const [regRole, setRegRole] = useState<'admin' | 'kadiv' | 'member'>('member');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [isCheckingNpm, setIsCheckingNpm] = useState(false);
  const [npmVerified, setNpmVerified] = useState(false);

  // Modal Reset Password / Lupa kata sandi
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotInput, setForgotInput] = useState('');
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotNeedsAdminHelp, setForgotNeedsAdminHelp] = useState(false);
  const rawAdminWa = String(import.meta.env.VITE_SUPERADMIN_WA || '6281233436196').replace(/\D/g, '');
  const adminWaNumber = rawAdminWa.startsWith('0') ? '62' + rawAdminWa.slice(1) : rawAdminWa;

  // Handler Kirim Email Reset Password
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');
    setForgotNeedsAdminHelp(false);

    if (!forgotInput.trim()) {
      setForgotError('NPM atau Email wajib diisi.');
      return;
    }

    setIsSendingReset(true);
    try {
      let emailTarget = forgotInput.trim();

      if (!emailTarget.includes('@')) {
        const [{ data: authMember }, { data: profMember }] = await Promise.all([
          (supabase.from('authorized_members') as any)
            .select('is_claimed')
            .or(`npm.eq.${emailTarget},nim.eq.${emailTarget}`)
            .maybeSingle(),
          (supabase.from('profiles') as any)
            .select('id, email')
            .or(`npm.eq.${emailTarget},nim.eq.${emailTarget}`)
            .maybeSingle(),
        ]);

        const isActivated = Boolean(authMember?.is_claimed === true) || Boolean(profMember?.id);
        if (!isActivated) {
          throw new Error(
            'Akun Anda belum diaktivasi. Silakan gunakan menu "Aktivasi Akun SIMAK" terlebih dahulu.'
          );
        }

        let resolvedEmail: string | null = null;
        try {
          const { data } = await (supabase.rpc as any)('get_email_by_npm', {
            input_npm: emailTarget,
          });
          if (data) resolvedEmail = data;
        } catch {}

        if (!resolvedEmail) {
          try {
            const { data } = await (supabase.rpc as any)('get_email_by_nim', {
              input_nim: emailTarget,
            });
            if (data) resolvedEmail = data;
          } catch {}
        }

        if (resolvedEmail && emailTarget === '2414101078' && resolvedEmail.toLowerCase() === 'admin@genbi-unma.ac.id') {
          resolvedEmail = null;
        }

        if (!resolvedEmail && profMember?.email) {
          if (!(emailTarget === '2414101078' && String(profMember.email).toLowerCase() === 'admin@genbi-unma.ac.id')) {
            resolvedEmail = profMember.email;
          }
        }

        if (!resolvedEmail) {
          throw new Error(
            'Email akun untuk NPM tersebut belum ditemukan. Silakan masukkan alamat Email yang Anda gunakan saat aktivasi.'
          );
        }
        emailTarget = resolvedEmail;
      }

      const resetResponse = await fetch('/api/send-reset-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailTarget }),
      });
      const resetPayload = await resetResponse.json().catch(() => null);
      if (!resetResponse.ok) {
        const resetError: any = new Error(
          resetPayload?.error || 'Gagal mengirim email pemulihan akun.'
        );
        resetError.code = resetPayload?.code || `http_${resetResponse.status}`;
        throw resetError;
      }

      setForgotSuccess(
        `Tautan untuk mengatur ulang kata sandi berhasil dikirim ke ${emailTarget}. Buka email Anda (periksa juga folder Spam), lalu klik tautannya untuk membuat kata sandi baru.`
      );
    } catch (err: any) {
      const rawMessage = String(err?.message || '');
      const rawCode = String(err?.code || '').toLowerCase();
      const isEmailDeliveryIssue =
        [
          'delivery_failed',
          'config_error',
          'rate_limited',
          'link_failed',
          'supabase_auth_failed',
          'server_error',
        ].includes(rawCode) ||
        /rate limit|too many requests|failed to fetch|email reset gagal dikirim/i.test(rawMessage);

      if (/failed to fetch|networkerror/i.test(rawMessage)) {
        setForgotNeedsAdminHelp(true);
        setForgotError(
          'Tidak dapat terhubung ke server reset kata sandi. Periksa koneksi internet lalu coba lagi, atau hubungi Super Admin.'
        );
      } else if (isEmailDeliveryIssue) {
        setForgotNeedsAdminHelp(true);
        setForgotError(
          rawMessage || 'Email reset gagal dikirim lewat layanan Resend. Coba lagi beberapa saat atau hubungi Super Admin.'
        );
      } else {
        setForgotError(rawMessage || 'Gagal mengirim email pemulihan akun.');
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Countdown timer untuk rate limiting lockout
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          setErrorMessage('');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // Cek apakah akun sedang terkunci saat NPM diinput
  useEffect(() => {
    if (identifier.trim()) {
      const rateStatus = checkRateLimit('login_' + identifier.trim(), 5, 30);
      if (rateStatus.isLocked && rateStatus.retryAfterSeconds > 0) {
        setCooldownSeconds(rateStatus.retryAfterSeconds);
      }
    }
  }, [identifier]);

  // Verifikasi NPM Whitelist SK
  const handleVerifyNpm = async () => {
    if (!regNpm.trim()) {
      setErrorMessage('Masukkan NPM terlebih dahulu.');
      return;
    }

    setIsCheckingNpm(true);
    setErrorMessage('');

    try {
      let data: any = null;
      try {
        const { data: rpcData, error } = await (supabase.rpc as any)('check_authorized_npm', {
          input_npm: regNpm.trim(),
        });
        if (!error && rpcData) data = rpcData;
      } catch {}

      if (!data) {
        const { data: fallbackData } = await (supabase.rpc as any)('check_authorized_nim', {
          input_nim: regNpm.trim(),
        });
        if (fallbackData) data = fallbackData;
      }

      if (!data || !data.authorized) {
        setNpmVerified(false);
        setErrorMessage(
          'NPM tidak terdaftar dalam SK Penerima Beasiswa GenBI UNMA. Silakan hubungi BPH untuk pendaftaran.'
        );
        return;
      }

      if (data.is_claimed) {
        setErrorMessage('NPM ini sudah diaktivasi sebelumnya. Silakan langsung Masuk.');
        setIdentifier(regNpm.trim());
        setIsRegisterMode(false);
        return;
      }

      // Berhasil diverifikasi di SK whitelist
      setFullName(data.full_name || '');
      setRegDivision(data.division || 'Publikasi dan Sosialisasi');
      setRegRole(data.role || 'member');
      setNpmVerified(true);
      setSuccessMessage(`Data ditemukan: ${data.full_name} (${data.role === 'kadiv' ? 'Kepala Divisi' : data.division})`);
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal memverifikasi NPM.');
    } finally {
      setIsCheckingNpm(false);
    }
  };

  // Handler Kirim Ulang Konfirmasi Email
  const handleResendConfirmation = async () => {
    if (!unconfirmedEmail) return;
    setIsResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: unconfirmedEmail,
      });
      if (error) throw error;
      setSuccessMessage(`Email konfirmasi baru telah dikirim ke ${unconfirmedEmail}. Cek inbox dan folder Spam Anda.`);
      setErrorMessage('');
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal mengirim ulang email konfirmasi.');
    } finally {
      setIsResending(false);
    }
  };

  // Handler Login Asli Supabase
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    setUnconfirmedEmail(null);

    if (!identifier.trim()) {
      setErrorMessage('NPM atau Email wajib diisi.');
      return;
    }
    if (!password.trim()) {
      setErrorMessage('Kata sandi wajib diisi.');
      return;
    }

    // 0. Cek Proteksi Brute-Force Rate Limiting (5x salah -> kunci 30 detik)
    const rateCheck = checkRateLimit('login_' + identifier.trim(), 5, 30);
    if (rateCheck.isLocked) {
      setCooldownSeconds(rateCheck.retryAfterSeconds);
      setErrorMessage(
        `Akun terkunci sementara karena 5x percobaan gagal. Silakan tunggu ${rateCheck.retryAfterSeconds} detik.`
      );
      return;
    }

    setIsLoading(true);

    try {
      let emailToLogin = identifier.trim();

      // Jika input berupa NPM (tidak mengandung @), wajib sudah terdaftar & diaktivasi di Supabase
      if (!emailToLogin.includes('@')) {
        const { data: accountState, error: accountStateError } = await (supabase.rpc as any)(
          'check_authorized_npm',
          { input_npm: emailToLogin }
        );

        if (accountStateError || !accountState?.authorized || accountState?.is_claimed !== true) {
          throw new Error(
            'Akun Anda belum diaktivasi. Silakan klik "Aktivasi Akun SIMAK" terlebih dahulu.'
          );
        }

        let resolvedEmail: string | null = null;
        try {
          const { data } = await (supabase.rpc as any)('get_email_by_npm', {
            input_npm: emailToLogin,
          });
          if (data) resolvedEmail = data;
        } catch {}

        if (!resolvedEmail) {
          try {
            const { data } = await (supabase.rpc as any)('get_email_by_nim', {
              input_nim: emailToLogin,
            });
            if (data) resolvedEmail = data;
          } catch {}
        }

        if (resolvedEmail) {
          emailToLogin = resolvedEmail;
        }
      }

      // Wajib login melalui Supabase Auth (hanya akun yang sudah aktivasi yang bisa masuk)
      const { data: authData, error: authError } = emailToLogin.includes('@')
        ? await supabase.auth.signInWithPassword({
            email: emailToLogin,
            password,
          })
        : { data: { user: null }, error: { message: 'NPM aktif belum memiliki email login yang valid.' } as any };

      if (authError) {
        if (authError.message.toLowerCase().includes('email not confirmed')) {
          setUnconfirmedEmail(emailToLogin);
          throw new Error(
            'Email belum dikonfirmasi. Silakan cek kotak masuk atau spam email Anda.'
          );
        }
        if (authError.message.toLowerCase().includes('invalid login credentials')) {
          throw new Error(
            'NPM/Email atau kata sandi salah, atau akun Anda belum diaktivasi.'
          );
        }
        throw authError;
      }

      if (authData.user) {
        // Ambil profil langsung dari database public.profiles
        const { data: profileData } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', authData.user.id)
          .single();

        const profile = profileData as any;
        const studentId = profile?.npm || profile?.nim || authData.user.user_metadata?.npm || authData.user.user_metadata?.nim || 'NPM';

        let localOverrides: Record<string, any> = {};
        try {
          const raw = localStorage.getItem('simak_whitelist_overrides');
          if (raw) localOverrides = JSON.parse(raw);
        } catch {}
        const ov = localOverrides[studentId];

        resetRateLimit('login_' + identifier.trim());
        onLoginSuccess(
          sanitizeMemberIdentity({
            id: authData.user.id,
            npm: studentId,
            nim: studentId,
            fullName: ov?.full_name || profile?.full_name || authData.user.user_metadata?.full_name || 'Anggota GenBI',
            division: ov?.division || profile?.division || authData.user.user_metadata?.division || 'Publikasi dan Sosialisasi',
            role: authData.user.app_metadata?.simak_role === 'superadmin'
              ? 'superadmin'
              : profile?.role === 'admin' || profile?.role === 'kadiv' ? profile.role : 'member',
          })
        );
      }
    } catch (err: any) {
      const failCheck = recordFailedAttempt('login_' + identifier.trim(), 5, 30);
      if (failCheck.isLocked) {
        setCooldownSeconds(failCheck.retryAfterSeconds);
        setErrorMessage(
          `Kata sandi salah 5 kali. Akses login dikunci sementara selama ${failCheck.retryAfterSeconds} detik demi keamanan.`
        );
      } else if (failCheck.remainingAttempts <= 2) {
        setErrorMessage(
          `${err.message || 'Gagal masuk.'} (Tersisa ${failCheck.remainingAttempts} kesempatan sebelum login dikunci sementara)`
        );
      } else {
        setErrorMessage(err.message || 'Gagal masuk. Periksa kembali NPM/Email dan kata sandi Anda.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Handler Aktivasi Akun (Register Murni Supabase)
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!regNpm.trim()) {
      setErrorMessage('NPM wajib diisi.');
      return;
    }

    if (!npmVerified) {
      setErrorMessage('Silakan verifikasi NPM Anda terlebih dahulu.');
      return;
    }

    if (!fullName.trim() || !regEmail.trim() || !regPassword.trim()) {
      setErrorMessage('Semua kolom formulir aktivasi wajib diisi.');
      return;
    }

    if (regPassword.length < 6) {
      setErrorMessage('Kata sandi minimal 6 karakter.');
      return;
    }

    setIsLoading(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: regEmail.trim(),
        password: regPassword,
        options: {
          data: {
            npm: regNpm.trim(),
            nim: regNpm.trim(),
            full_name: fullName.trim(),
            division: regDivision,
            role: regRole,
          },
        },
      });

      if (error) {
        throw error;
      }

      if (data.user) {
        if (data.session) {
          setSuccessMessage('Aktivasi akun berhasil! Anda dapat langsung masuk dengan NPM atau Email.');
        } else {
          setSuccessMessage(
            `Aktivasi berhasil! Tautan konfirmasi dikirim ke ${regEmail.trim()}. Silakan periksa inbox/spam email Anda.`
          );
          setUnconfirmedEmail(regEmail.trim());
        }
        setIsRegisterMode(false);
        setIdentifier(regNpm);
        setPassword(regPassword);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal melakukan aktivasi akun.');
    } finally {
      setIsLoading(false);
    }
  };

  const isDark = themeMode === 'dark';
  const classicPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).get('ui') === 'classic';

  return (
    <div
      data-soft-ui={classicPreview ? undefined : themeMode}
      className="login-page relative isolate flex min-h-dvh flex-col items-center bg-[#071d49] px-4 text-white sm:px-8"
    >
      <LoginBackdrop dark={isDark} />
      {/* Loading Satelit Animasi */}
      {isLoading && (
        <SatelliteLoader
          fullScreen
          message="Memverifikasi Autentikasi..."
          subMessage="Menghubungkan akun ke server resmi SIMAK GENBI..."
        />
      )}


      <header className="flex w-full max-w-[1240px] items-center gap-2 py-5 sm:gap-3 sm:py-8 lg:w-[90%]">
        <img src="/logo-genbi.png" alt="Logo GenBI UNMA" className="size-12 rounded-2xl bg-white p-1 object-contain sm:size-14" />
        <div className="mr-auto">
          <p className="text-sm font-extrabold sm:text-lg">GenBI Komisariat</p>
          <p className="text-[11px] font-medium text-blue-100 sm:text-sm">Universitas Majalengka</p>
        </div>
        <PwaInstallBanner compact className="max-sm:px-0 max-sm:[&>button]:size-10 max-sm:[&>button]:justify-center max-sm:[&>button]:rounded-full max-sm:[&>button]:bg-blue-950/40 sm:rounded-3xl sm:border sm:border-white/25 sm:bg-blue-950/50 sm:[&:has(p)]:pb-3" />
        <button
          type="button"
          onClick={() => setThemeMode(isDark ? 'light' : 'dark')}
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-white/40 bg-blue-950/30 transition hover:bg-blue-950/60"
          aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
        >
          {isDark ? <Sun size={19} /> : <Moon size={19} />}
        </button>

      </header>

      <main className="my-auto grid w-full max-w-[480px] items-center gap-6 py-3 lg:w-[90%] lg:max-w-[1240px] lg:grid-cols-[1fr_minmax(420px,44%)] lg:gap-12">
        <section className="login-intro text-center lg:text-left">
          <p className="text-[clamp(2rem,9vw,3rem)] font-extrabold leading-[1.04] tracking-[-.055em] lg:text-[clamp(5rem,7.8vw,7.5rem)]">
            <span className="lg:block">SIMAK</span>{' '}
            <span className="text-cyan-300">GenBI</span><span className="text-red-400">.</span>
          </p>
          <p className="mx-auto mt-3 max-w-[390px] text-balance text-sm font-medium leading-relaxed text-blue-50 lg:mx-0 lg:mt-6 lg:text-xl">
            Sistem Informasi Manajemen &amp; Keaktifan GenBI
          </p>
          <div className="mt-8 hidden items-center gap-4 text-xs font-bold uppercase tracking-[.22em] text-cyan-200 lg:flex">
            <span className="h-px w-12 bg-cyan-300" /> Energi untuk Negeri
          </div>
        </section>

        <div
          {...loginTilt}
          className={`login-panel w-full rounded-[28px] border px-6 py-8 shadow-2xl shadow-blue-950/30 backdrop-blur-xl sm:p-10 xl:p-12 ${
          isDark ? 'border-white/20 bg-slate-900/85' : 'border-white/80 bg-white/95 text-slate-900'
        }`}>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            {isRegisterMode ? 'Aktivasi akun' : 'Selamat datang!'}
          </h1>
          <p className={`mt-2 mb-7 text-sm leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            {isRegisterMode ? 'Verifikasi NPM untuk mengaktifkan akun SIMAK.' : 'Masuk ke akun SIMAK GenBI kamu.'}
          </p>

          {/* Alert Error / Success */}
          {errorMessage && (
            <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold space-y-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              {unconfirmedEmail && (
                <div className="pt-2 border-t border-rose-200/60 flex items-center justify-between">
                  <span className="text-[11px] text-rose-600 font-normal">
                    Belum terima email verifikasi?
                  </span>
                  <button
                    type="button"
                    onClick={handleResendConfirmation}
                    disabled={isResending}
                    className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-[10px] font-bold hover:bg-rose-700 disabled:opacity-60 transition cursor-pointer"
                  >
                    {isResending ? 'Mengirim...' : 'Kirim Ulang Email'}
                  </button>
                </div>
              )}
            </div>
          )}
          {successMessage && (
            <div className="mb-4 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Formulir: Login vs Aktivasi */}
          {!isRegisterMode ? (
            /* FORM LOGIN */
            <form onSubmit={handleLogin} className="space-y-5">
              <div className="space-y-1.5">
                <label htmlFor="login-id" className="block text-sm font-semibold">
                  NPM atau email
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <IdCard className="w-5 h-5" />
                  </div>
                  <input
                    type="text"
                    required
                    id="login-id"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Masukkan NPM atau email"
                    className={`w-full pl-11 pr-4 py-3 rounded-xl text-base sm:text-sm font-medium transition focus:outline-none focus:ring-2 ${
                      isDark
                        ? 'bg-slate-950/70 border border-slate-700/80 text-white placeholder-slate-400 focus:ring-blue-500/40 focus:border-blue-400'
                        : 'bg-white border border-slate-300 text-slate-900 placeholder-slate-500 focus:ring-blue-600/30 focus:border-blue-600 shadow-xs'
                    }`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label htmlFor="login-password" className="text-sm font-semibold">
                    Kata sandi
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotInput(identifier.trim());
                      setForgotError('');
                      setForgotSuccess('');
                      setShowForgotModal(true);
                    }}
                    className={`text-xs font-semibold hover:underline cursor-pointer ${
                      isDark ? 'text-cyan-400 hover:text-cyan-300' : 'text-blue-600 hover:text-blue-700'
                    }`}
                  >
                    Lupa kata sandi?
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-5 h-5" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    id="login-password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className={`w-full pl-11 pr-11 py-3 rounded-xl text-base sm:text-sm font-medium transition focus:outline-none focus:ring-2 ${
                      isDark
                        ? 'bg-slate-950/70 border border-slate-700/80 text-white placeholder-slate-400 focus:ring-blue-500/40 focus:border-blue-400'
                        : 'bg-white border border-slate-300 text-slate-900 placeholder-slate-500 focus:ring-blue-600/30 focus:border-blue-600 shadow-xs'
                    }`}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 px-3.5 flex items-center text-slate-500 hover:text-blue-500 transition cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {cooldownSeconds > 0 && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>
                    Login terkunci sementara karena 5 kali salah memasukkan kata sandi. Mohon tunggu <strong>{cooldownSeconds} detik</strong>.
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || cooldownSeconds > 0}
                className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 text-sm font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.98] disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Memverifikasi Akun...</span>
                  </>
                ) : cooldownSeconds > 0 ? (
                  <>
                    <Lock className="w-4 h-4 text-rose-200" />
                    <span>Login Terkunci ({cooldownSeconds}s)</span>
                  </>
                ) : (
                  <>
                    <span>Masuk</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            /* FORM AKTIVASI AKUN / REGISTER (CLOSED WHITELIST OLEH BPH) */
            <form onSubmit={handleRegister} className={`space-y-3.5 ${isDark ? '[&_label]:text-slate-300 [&_input]:bg-white [&_input]:text-slate-900' : ''}`}>
              <div className="p-3 bg-blue-50 border border-blue-200/70 rounded-2xl">
                <div className="flex items-start gap-2 text-blue-900 text-xs">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Registrasi Tertutup GenBI UNMA:</span> Masukkan NPM Anda untuk memeriksa kesesuaian dengan SK Resmi dari BPH.
                  </div>
                </div>
              </div>

              {/* Input NPM + Tombol Cek */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  NPM Anggota
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <IdCard className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
                    <input
                      type="text"
                      required
                      value={regNpm}
                      disabled={npmVerified}
                      onChange={(e) => {
                        setRegNpm(e.target.value);
                        setNpmVerified(false);
                      }}
                      placeholder="Masukkan NPM Anda"
                      className="w-full pl-10 pr-3 py-2.5 bg-white/70 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-600/30 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                  {!npmVerified ? (
                    <button
                      type="button"
                      onClick={handleVerifyNpm}
                      disabled={isCheckingNpm || !regNpm.trim()}
                      className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-semibold rounded-xl shadow-sm transition disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {isCheckingNpm ? 'Memeriksa...' : 'Cek SK'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setNpmVerified(false);
                        setFullName('');
                      }}
                      className="px-3 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold rounded-xl transition cursor-pointer shrink-0"
                    >
                      Ubah NPM
                    </button>
                  )}
                </div>
              </div>

              {/* Data Terbuka Hanya Setelah NPM Terverifikasi */}
              {npmVerified && (
                <div className="space-y-3.5 pt-1 animate-in fade-in duration-200">
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-emerald-950">{fullName}</p>
                      <p className="text-[11px] text-emerald-700">
                        {regRole === 'kadiv' ? 'Kepala Divisi' : regRole === 'admin' ? 'BPH' : 'Anggota'} • {regDivision}
                      </p>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Alamat Email Aktif
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="nama@email.com"
                        className="w-full pl-10 pr-3 py-2.5 bg-white/70 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Buat kata sandi baru
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
                      <input
                        type="password"
                        required
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        className="w-full pl-10 pr-3 py-2.5 bg-white/70 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.98] text-white text-xs font-bold rounded-xl shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Mengaktifkan Akun...</span>
                      </>
                    ) : (
                      <>
                        <span>Aktifkan Akun Saya</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Toggle Login / Register */}
          <div className={`mt-6 border-t pt-5 text-center text-[13px] ${
            isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-600'
          }`}>
            {isRegisterMode ? 'Sudah punya akun?' : 'Penerima beasiswa baru?'}{' '}
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode(!isRegisterMode);
                setErrorMessage('');
                setSuccessMessage('');
              }}
              className={`font-bold hover:underline cursor-pointer ${isDark ? 'text-blue-300' : 'text-blue-700'}`}
            >
              {isRegisterMode ? 'Masuk kembali' : 'Aktivasi Akun SIMAK'}
            </button>
          </div>
        </div>
      </main>

      <Footer showWhatsApp={false} className="text-white lg:py-7" />

      {/* Modal Dialog Lupa kata sandi / Reset Password */}
      {showForgotModal && (
        <SoftDialog label="Atur ulang kata sandi" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-6 shadow-2xl space-y-4 relative border border-slate-100 text-left text-slate-900">
            <button data-dismiss
              aria-label="Tutup"
              onClick={() => setShowForgotModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
                <KeyRound className="w-5 h-5" />
              </div>
              <h3 className="text-base font-black text-slate-900">
                Atur ulang kata sandi
              </h3>
              <p className="text-xs text-slate-500">
                Masukkan NPM atau alamat Email terdaftar Anda. Kami akan mengirimkan tautan untuk membuat kata sandi baru.
              </p>
            </div>

            {forgotError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{forgotError}</span>
              </div>
            )}

            {forgotError && forgotNeedsAdminHelp && (
              <a
                href={`https://wa.me/${adminWaNumber}?text=${encodeURIComponent(
                  `Halo Super Admin SIMAK GENBI, saya lupa kata sandi dan email reset sedang tidak bisa dikirim. Mohon bantuan reset akun saya${forgotInput.trim() ? ` (NPM/Email: ${forgotInput.trim()})` : ''}.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/20 transition cursor-pointer flex items-center justify-center gap-1.5 no-underline"
              >
                <MessageCircle className="w-4 h-4" />
                Hubungi Super Admin via WhatsApp
              </a>
            )}

            {forgotSuccess ? (
              <div className="space-y-3 pt-1">
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{forgotSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-3 pt-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    NPM atau Email
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotInput}
                    onChange={(e) => setForgotInput(e.target.value)}
                    placeholder="Contoh: 2414101078 atau email@unma.ac.id"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingReset}
                    className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/25 transition cursor-pointer disabled:opacity-70 flex items-center justify-center gap-1.5"
                  >
                    {isSendingReset ? 'Mengirim...' : 'Kirim Tautan'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </SoftDialog>
      )}

    </div>
  );
};

export default LoginPage;
