import { ProfilePhotos } from './components/ProfilePhotos';
import { lazy, Suspense, useState, useEffect, type FormEvent } from 'react';
import { DocumentVerificationView } from './components/DocumentVerificationView';
import { SatelliteLoader } from './components/SatelliteLoader';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import './components/SoftUI.css';
import { PwaUpdatePrompt } from './components/PwaUpdatePrompt';
import { supabase } from './lib/supabase';
import { purgeSuperAdminFromCache, sanitizeMemberIdentity } from './lib/attendanceSync';
import { KeyRound, AlertCircle, CheckCircle2 } from 'lucide-react';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const SuperAdminPage = lazy(() =>
  import('./pages/SuperAdminPage').then((module) => ({ default: module.SuperAdminPage }))
);

interface UserSession {
  id: string;
  npm: string;
  nim?: string;
  fullName: string;
  division: string;
  role: 'superadmin' | 'admin' | 'kadiv' | 'member';
}

export function App() {
  const [user, setUser] = useState<UserSession | null>(() => {
    // Restore session langsung dari localStorage agar saat refresh (F5) tidak hilang
    try {
      const saved = localStorage.getItem('simak_user_session');
      if (saved) {
        const parsed = sanitizeMemberIdentity(JSON.parse(saved));
        const cleanId = parsed.npm || parsed.nim;
        if (cleanId) {
          try {
            const rawWl = localStorage.getItem('simak_whitelist_overrides');
            if (rawWl) {
              const wl = JSON.parse(rawWl);
              const ov = wl[cleanId];
              if (ov?.full_name) parsed.fullName = ov.full_name;
              if (ov?.division) parsed.division = ov.division;
              // Role tidak boleh disimpulkan dari UUID lama atau nama divisi.
              // Cache hanya membantu tampilan; profil Supabase tetap sumber kebenaran.
              if (ov?.role) {
                parsed.role = ov.role;
              }
            }
          } catch {}
        }
        if (parsed.role === 'superadmin' || parsed.role === 'admin' || parsed.role === 'kadiv') return null;
        return {
          ...parsed,
          npm: parsed.npm || parsed.nim || '-',
          nim: parsed.npm || parsed.nim || '-',
        };
      }
    } catch {}
    return null;
  });

  const [isInitializing, setIsInitializing] = useState(true);
  const [adminViewMode, setAdminViewModeState] = useState<'admin' | 'member'>(() => {
    try {
      const savedMode = sessionStorage.getItem('simak_admin_view_mode');
      return savedMode === 'member' ? 'member' : 'admin';
    } catch {
      return 'admin';
    }
  });
  const setAdminViewMode = (mode: 'admin' | 'member') => {
    setAdminViewModeState(mode);
    try {
      sessionStorage.setItem('simak_admin_view_mode', mode);
    } catch {}
  };
  const [isVerifyingDoc, setIsVerifyingDoc] = useState(() => {
    return typeof window !== 'undefined' && window.location.search.includes('verify=doc');
  });
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => {
    return (
      typeof window !== 'undefined' &&
      (window.location.hash.includes('type=recovery') ||
        window.location.search.includes('type=recovery'))
    );
  });
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [recoverySuccess, setRecoverySuccess] = useState('');
  const [isSavingRecovery, setIsSavingRecovery] = useState(false);

  // Cek dan sinkronkan sesi autentikasi Supabase saat aplikasi dibuka
  useEffect(() => {
    purgeSuperAdminFromCache();
    const checkSession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const { data: profileData } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', session.user.id)
            .single();

          const profile = profileData as any;

          if (profile) {
            const activeUser: UserSession = sanitizeMemberIdentity({
              id: profile.id,
              npm: profile.npm || profile.nim || session.user.user_metadata?.npm || session.user.user_metadata?.nim || '-',
              nim: profile.nim || profile.npm || '-',
              fullName: profile.full_name,
              division: profile.division,
              role: session.user.app_metadata?.simak_role === 'superadmin'
                ? 'superadmin'
                : profile.role === 'admin' || profile.role === 'kadiv' ? profile.role : 'member',
            });
            setUser(activeUser);
            localStorage.setItem('simak_user_session', JSON.stringify(activeUser));
          } else {
            const fallbackUser: UserSession = sanitizeMemberIdentity({
              id: session.user.id,
              npm: session.user.user_metadata?.npm || session.user.user_metadata?.nim || '-',
              nim: session.user.user_metadata?.npm || session.user.user_metadata?.nim || '-',
              fullName: session.user.user_metadata?.full_name || 'Anggota GenBI',
              division: session.user.user_metadata?.division || 'Publikasi dan Sosialisasi',
              role: session.user.app_metadata?.simak_role === 'superadmin' ? 'superadmin' : 'member',
            });
            setUser(fallbackUser);
            localStorage.setItem('simak_user_session', JSON.stringify(fallbackUser));
          }
        }
      } catch {
        // Pertahankan user dari localStorage jika offline
      } finally {
        setIsInitializing(false);
      }
    };

    checkSession();

    // Listener perubahan state auth
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        return;
      }
      if (!session) {
        setUser(null);
      }
    });

    // Listener pembaruan data member secara realtime lintas perangkat (Desktop & Mobile)
    const handleMemberSync = (e: any) => {
      const detail = e?.detail;
      if (!detail) return;
      setUser((prev) => {
        if (!prev) return null;
        const myNpm = prev.npm || prev.nim;
        if (detail.npm === 'ALL_SYNC') {
          try {
            const raw = localStorage.getItem('simak_user_session');
            if (raw) return JSON.parse(raw);
          } catch {}
          return prev;
        }
        if (detail.npm === myNpm || detail.nim === myNpm) {
          const nextRole =
            detail.role === 'admin' || detail.role === 'kadiv' || detail.role === 'member'
              ? detail.role
              : prev.role;
          const updated: UserSession = {
            ...prev,
            fullName: detail.full_name || detail.fullName || prev.fullName,
            division: detail.division || prev.division,
            role: prev.role === 'superadmin' ? prev.role : nextRole,
          };
          localStorage.setItem('simak_user_session', JSON.stringify(updated));
          return updated;
        }
        return prev;
      });
    };
    window.addEventListener('simak_member_sync', handleMemberSync);

    return () => {
      authListener.subscription.unsubscribe();
      window.removeEventListener('simak_member_sync', handleMemberSync);
    };
  }, []);

  const handleLoginSuccess = (userProfile: UserSession) => {
    const normalized: UserSession = sanitizeMemberIdentity({
      ...userProfile,
      npm: userProfile.npm || userProfile.nim || '-',
      nim: userProfile.npm || userProfile.nim || '-',
    });
    setUser(normalized);
    localStorage.setItem('simak_user_session', JSON.stringify(normalized));
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignored
    }
    localStorage.removeItem('simak_user_session');
    setUser(null);
  };

  const handleSubmitRecoveryPassword = async (e: FormEvent) => {
    e.preventDefault();
    setRecoveryError('');
    setRecoverySuccess('');

    if (!recoveryPassword || recoveryPassword.length < 6) {
      setRecoveryError('Kata Sandi baru minimal 6 karakter.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setRecoveryError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setIsSavingRecovery(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
      if (error) throw error;
      setRecoverySuccess('Kata sandi baru berhasil disimpan! Mengarahkan ke halaman login...');
      setTimeout(async () => {
        try {
          await supabase.auth.signOut();
        } catch {}
        localStorage.removeItem('simak_user_session');
        window.history.replaceState({}, '', window.location.pathname);
        setUser(null);
        setIsPasswordRecovery(false);
        setRecoveryPassword('');
        setRecoveryConfirm('');
        setRecoverySuccess('');
      }, 1400);
    } catch (err: any) {
      setRecoveryError(err?.message || 'Gagal memperbarui kata sandi baru.');
    } finally {
      setIsSavingRecovery(false);
    }
  };

  if (isInitializing) {
    return (
      <SatelliteLoader
        fullScreen
        message="MEMUAT SIMAK GENBI"
        subMessage="Komisariat Universitas Majalengka • KPw BI Cirebon"
      />
    );
  }

  if (isPasswordRecovery) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-sm rounded-[32px] bg-white p-6 sm:p-7 shadow-2xl border border-slate-200/80 space-y-4">
          <div className="space-y-1">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
              <KeyRound className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">Buat Kata Sandi Baru</h2>
            <p className="text-xs text-slate-500">
              Masukkan kata sandi baru minimal 6 karakter untuk akun SIMAK GENBI Anda.
            </p>
          </div>

          {recoveryError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{recoveryError}</span>
            </div>
          )}

          {recoverySuccess ? (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{recoverySuccess}</span>
            </div>
          ) : (
            <form onSubmit={handleSubmitRecoveryPassword} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={recoveryPassword}
                  onChange={(e) => setRecoveryPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Ulangi Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={recoveryConfirm}
                  onChange={(e) => setRecoveryConfirm(e.target.value)}
                  placeholder="Ketik ulang kata sandi baru"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </div>
              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, '', window.location.pathname);
                    setIsPasswordRecovery(false);
                  }}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingRecovery}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer disabled:opacity-60"
                >
                  {isSavingRecovery ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (isVerifyingDoc) {
    return (
      <DocumentVerificationView
        onGoToLogin={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setIsVerifyingDoc(false);
        }}
      />
    );
  }

  if (!user) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <Suspense
      fallback={
        <SatelliteLoader
          fullScreen
          message="Memuat halaman"
          subMessage="Menyiapkan data SIMAK GenBI"
        />
      }
    >
      <ProfilePhotos key={user.id} userId={user.id} role={user.role}>
      {user.role === 'superadmin' ? (
        <SuperAdminPage onLogout={handleLogout} />
      ) : user.role === 'admin' ? (
        adminViewMode === 'member' ? (
          <DashboardPage
            user={user}
            onLogout={handleLogout}
            onSwitchToAdminView={() => setAdminViewMode('admin')}
          />
        ) : (
          <AdminDashboardPage
            user={user}
            onLogout={handleLogout}
            onSwitchToMemberView={() => setAdminViewMode('member')}
          />
        )
      ) : (
        <DashboardPage user={user} onLogout={handleLogout} />
      )}
      </ProfilePhotos>
      <PwaInstallBanner />
      <PwaUpdatePrompt />
    </Suspense>
  );
}

export default App;
