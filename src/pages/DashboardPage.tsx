import { identityFilter } from '../lib/identityFilter';
import React, { useState, useEffect, useRef } from 'react';
import {
  LogOut,
  ScanLine,
  FileText,
  Award,
  Clock,
  MapPin,
  CheckCircle2,
  X,
  RefreshCw,
  Sparkles,
  Camera,
  Keyboard,
  AlertCircle,
  CalendarDays,
  ShieldAlert,
  CheckCircle,
  Hourglass,
  CalendarX,
  Wifi,
  Info,
  ShieldCheck,
  User,
  Settings,
  Phone,
  GraduationCap,
  Trophy,
  Crown,
  Briefcase,
  Upload,
  Download,
  SlidersHorizontal,
  Share2,
  KeyRound,
  Eye,
  EyeOff,
  Bell,
  RotateCw,
  Trash2,
  Lock,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode } from 'html5-qrcode';
import html2canvas from 'html2canvas-pro';
import { supabase } from '../lib/supabase';
import { DEFAULT_ROSTER_60, DEFAULT_SEEDED_ATTENDANCES_60, DEFAULT_EVALUATIONS_60, computeEvaluationPredicate } from '../lib/defaultRoster';
import { evaluationRank } from '../lib/evaluationRules';
import { serverAttendanceEnabled, submitServerAttendance } from '../lib/serverAttendance';
import { resolveUserJabatan } from '../lib/roleMaster';
import { uploadProofToGDrive } from '../lib/gdrive';
import { normalizeStudentId, syncMemberUpdate } from '../lib/memberSync';
import { formatDateTimeWIB } from '../lib/dateUtils';
import { changeUserPin } from '../lib/authSecurity';
import { Footer } from '../components/Footer';
import { MobileBottomNav } from '../components/MobileBottomNav';
import {
  isPushNotificationEnabled,
  requestNotificationPermission,
  sendWebNotification,
  checkUpcomingAgendaReminders,
} from '../lib/notificationService';
import { filterDeletedAttendances, filterDeletedEvents, syncTombstonesFromCloud } from '../lib/eventSync';
import { fetchEventsCloud, fetchEvaluationsCloud, initMeshSync } from '../lib/meshSync';
import { checkRateLimit, recordFailedAttempt, resetRateLimit } from '../lib/rateLimiter';
import {
  recordUnifiedAttendance,
  applyEvaluationsOverrides,
  sanitizeMemberIdentity,
  EVALUATIONS_OVERRIDES_KEY,
  isSuperAdminAccount,
  purgeSuperAdminFromCache,
  isEventAttendedByUser,
} from '../lib/attendanceSync';
import { MubesAwardsMemberView } from '../components/MubesAwardsMemberView';
import { getMubesAwardsState, initMubesAwardsRealtime, fetchMubesAwardsCloud } from '../lib/awardsSync';
import { getLeaderboardPublishState, LeaderboardPublishState } from '../lib/leaderboardPublish';
import {
  enqueueOfflineAttendance,
  initOfflineQueueSync,
  getOfflineQueue,
  flushOfflineQueue,
} from '../lib/offlineQueue';
import { getPointSettings, syncPointSettingsFromCloud } from '../lib/pointSettings';
import { getActivePeriod, AcademicPeriod } from '../lib/periodSync';
import type { Event as EventType, MemberEvaluation, EvaluationPredicate, Role } from '../types/database';

interface DashboardPageProps {
  user: {
    id: string;
    npm: string;
    nim?: string;
    fullName: string;
    division: string;
    role: Role;
  };
  onLogout: () => void;
  onSwitchToAdminView?: () => void;
}

interface AttendanceRecord {
  id: string;
  event_id: string;
  status: 'hadir' | 'izin' | 'sakit' | 'alfa' | 'delegasi';
  proof_url: string | null;
  verified: boolean;
  scanned_at: string;
  event_title?: string;
  event_points?: number;
  event_date?: string;
  event_category?: string;
}

const LEGACY_DUMMY_EVENT_IDS = new Set([
  'e1111111-1111-1111-1111-111111111111',
  'e2222222-2222-2222-2222-222222222222',
  'e3333333-3333-3333-3333-333333333333',
  'e4444444-4444-4444-4444-444444444444',
]);

const normalizeBphEvent = (ev: any): any => {
  if (ev?.id === 'evt-genpeka-2026') {
    return {
      ...ev,
      title: 'Genpeka Vol 2 Tajur',
      points: Number(ev.points) < 50 ? 100 : Number(ev.points || 100),
      location_name: ev.location_name || 'Desa Tajur',
    };
  }
  return ev;
};

// Data agenda resmi GenBI UNMA (Standar BPH Excel: 100 Poin per kegiatan)
const DEFAULT_SAMPLE_EVENTS: EventType[] = [
  {
    id: 'evt-genpeka-2026',
    title: 'Genpeka Vol 2 Tajur',
    category: 'Proker',
    event_date: '2026-11-22T08:00:00.000Z',
    points: 100,
    qr_token: 'GENPEKA-VOL2-TAJUR',
    is_active: true,
    require_location: false,
    target_lat: -6.8362,
    target_lng: 108.2275,
    radius_meters: 250,
    location_name: 'Desa Tajur',
    created_by: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 'evt-mubes-2026',
    title: 'MUBES (Musyawarah Besar GenBI UNMA)',
    category: 'Wajib',
    event_date: '2026-11-26T08:00:00.000Z',
    points: 100,
    qr_token: 'MUBES-GENBI-2026',
    is_active: true,
    require_location: false,
    target_lat: -6.8362,
    target_lng: 108.2275,
    radius_meters: 250,
    location_name: 'Universitas Majalengka',
    created_by: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 'evt-del-bnsp-2026',
    title: 'Delegasi Sertifikasi BNSP',
    category: 'Wajib',
    event_date: '2026-08-15T08:00:00.000Z',
    points: 100,
    qr_token: 'DELEGASI-BNSP-2026',
    is_active: true,
    require_location: false,
    target_lat: -6.7063,
    target_lng: 108.557,
    radius_meters: 50000,
    location_name: 'KPw BI Cirebon',
    created_by: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 'evt-del-hiv-2026',
    title: 'Delegasi Talkshow HIV/AIDS',
    category: 'Wajib',
    event_date: '2026-09-20T08:00:00.000Z',
    points: 100,
    qr_token: 'DELEGASI-HIV-2026',
    is_active: true,
    require_location: false,
    target_lat: -6.8362,
    target_lng: 108.2275,
    radius_meters: 50000,
    location_name: 'Majalengka / Eksternal',
    created_by: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 'evt-del-tot-2026',
    title: 'Delegasi Training of Trainer (TOT)',
    category: 'Wajib',
    event_date: '2026-10-10T08:00:00.000Z',
    points: 100,
    qr_token: 'DELEGASI-TOT-2026',
    is_active: true,
    require_location: false,
    target_lat: -6.7063,
    target_lng: 108.557,
    radius_meters: 50000,
    location_name: 'KPw BI Cirebon',
    created_by: null,
    created_at: new Date().toISOString(),
  },
];

const DEFAULT_SAMPLE_LEADERBOARD: MemberEvaluation[] = DEFAULT_EVALUATIONS_60;

const DEFAULT_SAMPLE_ATTENDANCES: AttendanceRecord[] = [
  {
    id: 'att-1',
    event_id: 'sample-evt-1',
    status: 'hadir',
    proof_url: null,
    verified: true,
    scanned_at: new Date(Date.now() - 86400000 * 3).toISOString(),
    event_title: 'Sosialisasi Cinta Bangga Paham (CBP) Rupiah ke SMA Majalengka',
    event_points: 15,
    event_date: new Date(Date.now() - 86400000 * 3).toISOString(),
    event_category: 'Proker',
  },
  {
    id: 'att-2',
    event_id: 'sample-evt-2',
    status: 'hadir',
    proof_url: null,
    verified: true,
    scanned_at: new Date(Date.now() - 86400000 * 10).toISOString(),
    event_title: 'Orientasi & Pembekalan Awal Penerima Beasiswa Bank Indonesia',
    event_points: 25,
    event_date: new Date(Date.now() - 86400000 * 10).toISOString(),
    event_category: 'Wajib',
  },
];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  user,
  onLogout,
  onSwitchToAdminView,
}) => {
  const rawCurrentNpm = user.npm || user.nim || '-';
  const currentNpm = rawCurrentNpm;

  // Profil asli tersinkronisasi murni dari database
  const [profile, setProfile] = useState<{
    id: string;
    npm: string;
    nim: string;
    fullName: string;
    division: string;
    role: string;
    jabatan?: string | null;
    phone?: string | null;
    studyProgram?: string | null;
    semester?: number | null;
    penerimaan?: number | null;
    bio?: string | null;
    avatarUrl?: string | null;
  }>({
    id: user.id,
    npm: currentNpm,
    nim: currentNpm,
    fullName: user.fullName,
    division: user.division,
    role: user.role,
    jabatan: (() => {
      const cleanId = normalizeStudentId(currentNpm);
      const seedMatch = DEFAULT_ROSTER_60.find((m) => m.npm === cleanId);
      return seedMatch?.jabatan || resolveUserJabatan({ role: user.role, division: user.division });
    })(),
    semester: (() => {
      const cleanId = normalizeStudentId(currentNpm);
      return DEFAULT_ROSTER_60.find((m) => m.npm === cleanId)?.semester ?? null;
    })(),
    penerimaan: (() => {
      const cleanId = normalizeStudentId(currentNpm);
      return DEFAULT_ROSTER_60.find((m) => m.npm === cleanId)?.penerimaan ?? null;
    })(),
    phone: (() => {
      try {
        const byId = localStorage.getItem('simak_profile_extra_' + user.id);
        if (byId) return JSON.parse(byId)?.phone || null;
        const byNpm = localStorage.getItem('simak_profile_extra_' + currentNpm);
        if (byNpm) return JSON.parse(byNpm)?.phone || null;
      } catch {}
      return null;
    })(),
    studyProgram: (() => {
      try {
        const byId = localStorage.getItem('simak_profile_extra_' + user.id);
        if (byId) return JSON.parse(byId)?.study_program || null;
        const byNpm = localStorage.getItem('simak_profile_extra_' + currentNpm);
        if (byNpm) return JSON.parse(byNpm)?.study_program || null;
      } catch {}
      return null;
    })(),
    bio: (() => {
      try {
        const byId = localStorage.getItem('simak_profile_extra_' + user.id);
        if (byId) return JSON.parse(byId)?.bio || null;
        const byNpm = localStorage.getItem('simak_profile_extra_' + currentNpm);
        if (byNpm) return JSON.parse(byNpm)?.bio || null;
      } catch {}
      return null;
    })(),
    avatarUrl: (() => {
      try {
        return localStorage.getItem('simak_avatar_' + user.id) || null;
      } catch {
        return null;
      }
    })(),
  });

  const [events, setEvents] = useState<EventType[]>(
    [...DEFAULT_SAMPLE_EVENTS].sort(
      (a, b) => new Date(b.event_date || 0).getTime() - new Date(a.event_date || 0).getTime()
    )
  );
  const [attendances, setAttendances] = useState<AttendanceRecord[]>(() => {
    try {
      const saved = localStorage.getItem('simak_attendances_' + user.id);
      if (saved) return JSON.parse(saved);
    } catch {}
    return DEFAULT_SAMPLE_ATTENDANCES;
  });

  const [leaderboard, setLeaderboard] = useState<MemberEvaluation[]>(() => {
    try {
      purgeSuperAdminFromCache();
      const saved = localStorage.getItem('simak_leaderboard_cache');
      if (saved) return JSON.parse(saved).filter((m: any) => !isSuperAdminAccount(m));
    } catch {}
    return DEFAULT_SAMPLE_LEADERBOARD.filter((m) => !isSuperAdminAccount(m));
  });
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(false);

  const [evaluation, setEvaluation] = useState<MemberEvaluation>(() => {
    try {
      const saved = localStorage.getItem('simak_eval_' + user.id);
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      user_id: user.id,
      npm: currentNpm,
      nim: currentNpm,
      email: null,
      full_name: user.fullName,
      division: user.division as any,
      role: user.role,
      avatar_url: (() => {
        try {
          return localStorage.getItem('simak_avatar_' + user.id) || null;
        } catch {
          return null;
        }
      })(),
      total_points: 0,
      total_hadir: 0,
      total_izin: 0,
      total_alfa: 0,
      attendance_percentage: 0,
      predicate: 'Anggota Baru',
    };
  });

  // Active Tab & Filter Leaderboard
  const [activeTab, setActiveTab] = useState<'events' | 'history' | 'leaderboard' | 'mubes-awards' | 'tiers'>('events');
  const [agendaPage, setAgendaPage] = useState(1);
  const totalAgendaPages = Math.max(1, Math.ceil(events.length / 5));
  const safeAgendaPage = Math.min(agendaPage, totalAgendaPages);
  const paginatedEvents = events.slice(
    (safeAgendaPage - 1) * 5,
    safeAgendaPage * 5
  );
  const [historyPage, setHistoryPage] = useState(1);
  const sortedAttendances = [...attendances].sort(
    (a, b) => new Date(b.scanned_at).getTime() - new Date(a.scanned_at).getTime()
  );
  const totalHistoryPages = Math.max(1, Math.ceil(sortedAttendances.length / 5));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const paginatedAttendances = sortedAttendances.slice(
    (safeHistoryPage - 1) * 5,
    safeHistoryPage * 5
  );
  const [selectedLeaderboardDivision, setSelectedLeaderboardDivision] = useState<string>('Semua');
  const [leaderboardSortOrder, setLeaderboardSortOrder] = useState<'highest' | 'lowest'>('highest');
  const [awardsState, setAwardsState] = useState(() => getMubesAwardsState());
  const [pointSettings, setPointSettings] = useState(() => getPointSettings());
  const [currentPeriod, setCurrentPeriod] = useState<AcademicPeriod>(() => getActivePeriod());
  const [leaderboardPublish, setLeaderboardPublish] = useState<LeaderboardPublishState>(() =>
    getLeaderboardPublishState()
  );

  useEffect(() => {
    if (agendaPage > totalAgendaPages) setAgendaPage(totalAgendaPages);
  }, [agendaPage, totalAgendaPages]);

  useEffect(() => {
    setAgendaPage(1);
  }, [events.length]);

  useEffect(() => {
    if (historyPage > totalHistoryPages) setHistoryPage(totalHistoryPages);
  }, [historyPage, totalHistoryPages]);

  useEffect(() => {
    setHistoryPage(1);
  }, [attendances.length]);

  useEffect(() => {
    const handleSyncPeriod = () => {
      setCurrentPeriod(getActivePeriod());
    };
    window.addEventListener('simak_period_sync', handleSyncPeriod);
    window.addEventListener('storage', handleSyncPeriod);
    return () => {
      window.removeEventListener('simak_period_sync', handleSyncPeriod);
      window.removeEventListener('storage', handleSyncPeriod);
    };
  }, []);

  useEffect(() => {
    const handleSyncLeaderboardPublish = (e?: any) => {
      setLeaderboardPublish(e?.detail || getLeaderboardPublishState());
    };
    window.addEventListener('simak_leaderboard_publish_updated', handleSyncLeaderboardPublish);
    window.addEventListener('storage', handleSyncLeaderboardPublish);
    return () => {
      window.removeEventListener('simak_leaderboard_publish_updated', handleSyncLeaderboardPublish);
      window.removeEventListener('storage', handleSyncLeaderboardPublish);
    };
  }, []);

  useEffect(() => {
    syncPointSettingsFromCloud().then((s) => setPointSettings(s)).catch(() => {});
    const handleSyncPointSettings = (e?: any) => {
      setPointSettings(e?.detail || getPointSettings());
    };
    window.addEventListener('simak_point_settings_updated', handleSyncPointSettings);
    window.addEventListener('storage', handleSyncPointSettings);
    return () => {
      window.removeEventListener('simak_point_settings_updated', handleSyncPointSettings);
      window.removeEventListener('storage', handleSyncPointSettings);
    };
  }, []);

  useEffect(() => {
    const handleSyncAwards = () => setAwardsState(getMubesAwardsState());
    window.addEventListener('simak_awards_sync', handleSyncAwards);
    window.addEventListener('storage', handleSyncAwards);
    const cleanupRealtime = initMubesAwardsRealtime((state) => setAwardsState(state));
    return () => {
      window.removeEventListener('simak_awards_sync', handleSyncAwards);
      window.removeEventListener('storage', handleSyncAwards);
      cleanupRealtime();
    };
  }, []);

  // Ref Kartu ID untuk Export PNG
  const memberCardRefs = useRef<Record<'front' | 'back', HTMLDivElement | null>>({ front: null, back: null });
  const proofFileInputRef = useRef<HTMLInputElement | null>(null);
  const delegasiFileInputRef = useRef<HTMLInputElement | null>(null);
  const delegasiCameraInputRef = useRef<HTMLInputElement | null>(null);
  const [isDownloadingCard, setIsDownloadingCard] = useState(false);
  const [cardSide, setCardSide] = useState<'front' | 'back'>('front');

  // Modals state
  const [showQrModal, setShowQrModal] = useState(false);
  const [showIzinModal, setShowIzinModal] = useState(false);
  const [showDelegasiModal, setShowDelegasiModal] = useState<boolean>(() => {
    try {
      return Boolean(sessionStorage.getItem('simak_delegasi_draft'));
    } catch {
      return false;
    }
  });
  const [showScanModal, setShowScanModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [scanMode, setScanMode] = useState<'camera' | 'manual'>('camera');

  // Delegasi Bank Indonesia (Wilayah 9 & 10) State
  const [delegasiTitle, setDelegasiTitle] = useState('');
  const [delegasiCity, setDelegasiCity] = useState('Kantor Perwakilan BI Cirebon');
  const [delegasiNote, setDelegasiNote] = useState('');
  const [delegasiFile, setDelegasiFile] = useState<File | null>(null);
  const [delegasiFileUrl, setDelegasiFileUrl] = useState('');
  const [isUploadingDelegasi, setIsUploadingDelegasi] = useState(false);
  const [delegasiSuccess, setDelegasiSuccess] = useState(false);
  const [delegasiGps, setDelegasiGps] = useState<{ lat: number; lng: number } | null>(null);
  const [isFetchingDelegasiGps, setIsFetchingDelegasiGps] = useState(false);

  // Simpan draf form delegasi di sessionStorage agar aman jika browser mobile me-reload saat buka kamera/galeri
  useEffect(() => {
    try {
      if (showDelegasiModal && !delegasiSuccess) {
        sessionStorage.setItem(
          'simak_delegasi_draft',
          JSON.stringify({ title: delegasiTitle, city: delegasiCity, note: delegasiNote })
        );
      } else {
        sessionStorage.removeItem('simak_delegasi_draft');
      }
    } catch {}
  }, [showDelegasiModal, delegasiSuccess, delegasiTitle, delegasiCity, delegasiNote]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('simak_delegasi_draft');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.title) setDelegasiTitle(parsed.title);
        if (parsed.city) setDelegasiCity(parsed.city);
        if (parsed.note) setDelegasiNote(parsed.note);
      }
    } catch {}
  }, []);

  // Profile Edit Form State
  const [editFullName, setEditFullName] = useState(user.fullName);
  const [editPhone, setEditPhone] = useState(() => {
    try {
      const byId = localStorage.getItem('simak_profile_extra_' + user.id);
      if (byId) return JSON.parse(byId)?.phone || '';
      const byNpm = localStorage.getItem('simak_profile_extra_' + currentNpm);
      if (byNpm) return JSON.parse(byNpm)?.phone || '';
    } catch {}
    return '';
  });
  const [editStudyProgram, setEditStudyProgram] = useState(() => {
    try {
      const byId = localStorage.getItem('simak_profile_extra_' + user.id);
      if (byId) return JSON.parse(byId)?.study_program || '';
      const byNpm = localStorage.getItem('simak_profile_extra_' + currentNpm);
      if (byNpm) return JSON.parse(byNpm)?.study_program || '';
    } catch {}
    return '';
  });
  const [editBio, setEditBio] = useState(() => {
    try {
      const byId = localStorage.getItem('simak_profile_extra_' + user.id);
      if (byId) return JSON.parse(byId)?.bio || '';
      const byNpm = localStorage.getItem('simak_profile_extra_' + currentNpm);
      if (byNpm) return JSON.parse(byNpm)?.bio || '';
    } catch {}
    return '';
  });
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Scanner & Presensi State
  const [manualToken, setManualToken] = useState('');
  const [scannerMessage, setScannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSubmittingAttendance, setIsSubmittingAttendance] = useState(false);
  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const qrImageInputRef = useRef<HTMLInputElement | null>(null);
  const isProcessingScanRef = useRef<boolean>(false);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);

  // Pop-up Notifikasi Berhasil Presensi & Sinkronisasi Leaderboard
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  // Form Ubah Password / PIN Mandiri State
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isPushEnabled, setIsPushEnabled] = useState(isPushNotificationEnabled());
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(() => {
    return getOfflineQueue().length;
  });
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [attendanceSuccessData, setAttendanceSuccessData] = useState<{
    eventTitle: string;
    category: string;
    pointsAdded: number;
    totalPoints: number;
    predicate: string;
    scannedAt: string;
    locationNote?: string;
  } | null>(null);

  // Form Izin State
  const [selectedEventId, setSelectedEventId] = useState('');
  const [jenisIzin, setJenisIzin] = useState<'izin' | 'sakit'>('izin');
  const [alasanIzin, setAlasanIzin] = useState('Sakit dengan Surat Keterangan Dokter');
  const [proofUrl, setProofUrl] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [keteranganIzin, setKeteranganIzin] = useState('');
  const [izinSuccess, setIzinSuccess] = useState(false);

  // Foto Profil ID Card & Akun Anggota
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  // Helper kompresi foto profil menjadi format persegi (Square 1:1) dan hemat memori
  const processProfileImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      // 1. Validasi batas ukuran file (maksimal 5 MB)
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('Ukuran foto profil melebihi batas maksimal 5 MB. Silakan pilih foto dengan resolusi lebih kecil.'));
        return;
      }
      // 2. Validasi format gambar yang diizinkan
      if (!file.type.startsWith('image/')) {
        reject(new Error('File yang dipilih bukan berkas gambar yang sah.'));
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        try {
          // Hitung crop 1:1 di tengah (center crop)
          const size = Math.min(img.width, img.height);
          const startX = (img.width - size) / 2;
          const startY = (img.height - size) / 2;

          const targetSize = 400; // Resolusi 400x400 sangat tajam untuk ID Card & avatar
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');

          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Gagal memproses gambar pada canvas.'));
            return;
          }

          ctx.drawImage(img, startX, startY, size, size, 0, 0, targetSize, targetSize);
          const base64Data = canvas.toDataURL('image/jpeg', 0.85);

          // Bersihkan memori canvas & object URL
          canvas.width = 0;
          canvas.height = 0;
          URL.revokeObjectURL(objectUrl);

          resolve(base64Data);
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Gagal memuat berkas gambar.'));
      };

      img.src = objectUrl;
    });
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAvatar(true);
    try {
      const base64Avatar = await processProfileImage(file);
      const cleanNpm = normalizeStudentId(profile.npm || profile.nim || user.npm || user.nim || '');

      // 1. Simpan langsung ke cache lokal agar ID Card & Leaderboard langsung menampilkan foto tanpa delay
      try {
        localStorage.setItem('simak_avatar_' + user.id, base64Avatar);
        if (cleanNpm) {
          localStorage.setItem('simak_avatar_' + cleanNpm, base64Avatar);
        }
      } catch {}

      setProfile((prev) => ({
        ...prev,
        avatarUrl: base64Avatar,
      }));

      // 2. Sinkronisasi ke Supabase
      let finalUrl = base64Avatar;
      if (!user.id.startsWith('demo-')) {
        try {
          const response = await fetch(base64Avatar);
          const blob = await response.blob();
          const fileName = `avatar_${cleanNpm || user.id}_${Date.now()}.jpg`;

          const { error: storageError } = await supabase.storage
            .from('avatars')
            .upload(fileName, blob, {
              contentType: 'image/jpeg',
              upsert: true,
            });

          if (!storageError) {
            const { data: publicData } = supabase.storage
              .from('avatars')
              .getPublicUrl(fileName);
            if (publicData?.publicUrl) {
              finalUrl = publicData.publicUrl;
              try {
                localStorage.setItem('simak_avatar_' + user.id, finalUrl);
                if (cleanNpm) localStorage.setItem('simak_avatar_' + cleanNpm, finalUrl);
              } catch {}
              setProfile((prev) => ({
                ...prev,
                avatarUrl: finalUrl,
              }));
            }
          }
        } catch (storageErr) {
          console.warn('Storage upload note:', storageErr);
        }

        // Update kolom avatar_url di tabel profiles
        await (supabase.from('profiles') as any)
          .update({ avatar_url: finalUrl })
          .eq('id', user.id);

        // Update juga di member_evaluations agar sinkron di seluruh leaderboard & sistem
        await (supabase.from('member_evaluations') as any)
          .update({ avatar_url: finalUrl })
          .eq('user_id', user.id);
      }

      // Update juga di simak_evaluations_overrides
      try {
        const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
        let ovMap: Record<string, any> = rawOv ? JSON.parse(rawOv) : {};
        if (ovMap[user.id]) ovMap[user.id] = { ...ovMap[user.id], avatar_url: finalUrl };
        if (cleanNpm && ovMap[cleanNpm]) ovMap[cleanNpm] = { ...ovMap[cleanNpm], avatar_url: finalUrl };
        localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(ovMap));
      } catch {}

      // Update di simak_leaderboard_cache
      try {
        const rawLb = localStorage.getItem('simak_leaderboard_cache');
        if (rawLb) {
          const lb = JSON.parse(rawLb);
          const updatedLb = lb.map((item: any) =>
            item.user_id === user.id || (cleanNpm && normalizeStudentId(item.npm || item.nim) === cleanNpm)
              ? { ...item, avatar_url: finalUrl }
              : item
          );
          localStorage.setItem('simak_leaderboard_cache', JSON.stringify(updatedLb));
        }
      } catch {}

      // Broadcast update ke seluruh tab & komponen admin
      try {
        window.dispatchEvent(
          new CustomEvent('simak_avatar_updated', {
            detail: { userId: user.id, npm: cleanNpm, avatarUrl: finalUrl },
          })
        );
      } catch {}

      setLeaderboard((prev) =>
        prev.map((item) =>
          item.user_id === user.id || (cleanNpm && normalizeStudentId(item.npm || item.nim) === cleanNpm)
            ? { ...item, avatar_url: finalUrl }
            : item
        )
      );

      showToast('Foto profil ID Card berhasil dipasang dan tersinkronisasi!', 'success');
    } catch (err: any) {
      showToast(err.message || 'Gagal memproses foto profil.', 'error');
    } finally {
      setIsUploadingAvatar(false);
      if (avatarFileInputRef.current) {
        avatarFileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveAvatar = async () => {
    if (!confirm('Apakah Anda yakin ingin menghapus foto profil ini?')) return;

    setIsUploadingAvatar(true);
    try {
      const cleanNpm = normalizeStudentId(profile.npm || profile.nim || user.npm || user.nim || '');
      try {
        localStorage.removeItem('simak_avatar_' + user.id);
        if (cleanNpm) localStorage.removeItem('simak_avatar_' + cleanNpm);
      } catch {}

      setProfile((prev) => ({
        ...prev,
        avatarUrl: null,
      }));

      if (!user.id.startsWith('demo-')) {
        await (supabase.from('profiles') as any)
          .update({ avatar_url: null })
          .eq('id', user.id);

        await (supabase.from('member_evaluations') as any)
          .update({ avatar_url: null })
          .eq('user_id', user.id);
      }

      try {
        window.dispatchEvent(
          new CustomEvent('simak_avatar_updated', {
            detail: { userId: user.id, npm: cleanNpm, avatarUrl: null },
          })
        );
      } catch {}

      setLeaderboard((prev) =>
        prev.map((item) =>
          item.user_id === user.id || (cleanNpm && normalizeStudentId(item.npm || item.nim) === cleanNpm)
            ? { ...item, avatar_url: null }
            : item
        )
      );

      showToast('Foto profil berhasil dihapus.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Gagal menghapus foto profil.', 'error');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Toast Notification State
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' | 'warning' } | null>(null);

  // QR Anggota Timer
  const [qrCodeTimer, setQrCodeTimer] = useState(45);

  const showToast = (message: string, type: 'success' | 'info' | 'error' | 'warning' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // 1. Fetch Profile secara independen
  const fetchProfile = async () => {
    let overrides: Record<string, any> = {};
    try {
      const rawOv = localStorage.getItem('simak_whitelist_overrides');
      if (rawOv) overrides = JSON.parse(rawOv);
    } catch {}

    const myCleanId = normalizeStudentId(user.npm || user.nim);
    const myOverride = overrides[myCleanId];

    // Baca data tambahan profil tersimpan dari localStorage
    let localExtra: any = null;
    try {
      const byId = localStorage.getItem('simak_profile_extra_' + user.id);
      const byNpm = localStorage.getItem('simak_profile_extra_' + myCleanId);
      if (byId) localExtra = JSON.parse(byId);
      else if (byNpm) localExtra = JSON.parse(byNpm);
    } catch {}

    // Inisialisasi default demo & mode simulasi Super Admin untuk profil
    if (user.id.startsWith('demo-') || user.id.startsWith('simulasi-')) {
      const isSimulasiKadiv = user.role === 'kadiv';
      let defaultProdi = localExtra?.study_program || (isSimulasiKadiv ? 'Sistem Informasi' : 'Informatika');
      let defaultBio =
        localExtra?.bio ||
        (isSimulasiKadiv
          ? `Kepala Divisi ${user.division || 'Publikasi dan Sosialisasi'} GenBI UNMA`
          : user.role === 'admin'
          ? 'Pengurus Harian GenBI UNMA • Dedikasi Untuk Negeri'
          : 'Penerima Beasiswa Bank Indonesia Komisariat UNMA');
      let defaultPhone = localExtra?.phone || '081234567890';
      if (user.nim === '2214100010') {
        defaultProdi = localExtra?.study_program || 'Sistem Informasi';
        defaultBio = localExtra?.bio || 'Kepala Divisi Publikasi dan Sosialisasi GenBI UNMA';
        defaultPhone = localExtra?.phone || '082345678901';
      } else if (user.nim === '2414101058') {
        defaultProdi = localExtra?.study_program || 'Informatika';
        defaultBio = localExtra?.bio || 'Penerima Beasiswa Bank Indonesia Komisariat UNMA';
        defaultPhone = localExtra?.phone || '083456789012';
      }
      setProfile((prev) => ({
        ...prev,
        fullName: user.id.startsWith('simulasi-') ? user.fullName : (myOverride?.full_name || localExtra?.full_name || prev.fullName),
        division: user.id.startsWith('simulasi-') ? user.division : (myOverride?.division || prev.division),
        role: user.id.startsWith('simulasi-') ? user.role : (myOverride?.role || prev.role),
        studyProgram: localExtra?.study_program || prev.studyProgram || defaultProdi,
        bio: localExtra?.bio || prev.bio || defaultBio,
        phone: localExtra?.phone || prev.phone || defaultPhone,
      }));
      setEditFullName(user.id.startsWith('simulasi-') ? user.fullName : (myOverride?.full_name || localExtra?.full_name || user.fullName));
      setEditPhone(localExtra?.phone || defaultPhone);
      setEditStudyProgram(localExtra?.study_program || defaultProdi);
      setEditBio(localExtra?.bio || defaultBio);
      return;
    }

    try {
      let p: any = null;
      try {
        const { data: profData } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();
        p = profData;
      } catch {}

      if (!p && myCleanId) {
        try {
          const { data: profByNpm } = await supabase
            .from('profiles')
            .select('*')
            .or(identityFilter(['npm', myCleanId], ['nim', myCleanId]))
            .maybeSingle();
          p = profByNpm;
        } catch {}
      }

      const cachedAvatar = (() => {
        try {
          return localStorage.getItem('simak_avatar_' + user.id);
        } catch {
          return null;
        }
      })();
      const studentId = p?.npm || p?.nim || user.npm || user.nim || '-';
      const cleanId = normalizeStudentId(studentId);
      const cachedAvatarByNpm = cleanId ? localStorage.getItem('simak_avatar_' + cleanId) : null;
      const effectiveAvatar = p?.avatar_url || cachedAvatar || cachedAvatarByNpm || null;
      if (effectiveAvatar) {
        try {
          if (!cachedAvatar) localStorage.setItem('simak_avatar_' + user.id, effectiveAvatar);
          if (cleanId && !cachedAvatarByNpm) localStorage.setItem('simak_avatar_' + cleanId, effectiveAvatar);
        } catch {}
      }
      const ov = overrides[cleanId] || myOverride;

      const finalPhone = p?.phone || localExtra?.phone || null;
      const finalProdi = p?.study_program || localExtra?.study_program || null;
      const finalBio = p?.bio || localExtra?.bio || null;
      let finalFullName = p?.full_name || ov?.full_name || localExtra?.full_name || user.fullName;
      let finalAvatar = effectiveAvatar;
      const seedMatch = DEFAULT_ROSTER_60.find((m) => m.npm === cleanId);
      const finalDivision = p?.division || ov?.division || seedMatch?.division || user.division;
      const finalRole = p?.role || ov?.role || seedMatch?.role || user.role;
      const finalJabatan =
        p?.jabatan ||
        ov?.jabatan ||
        seedMatch?.jabatan ||
        resolveUserJabatan({ role: finalRole, division: finalDivision });

      const effectiveStudentId = studentId;
      const effectiveSeed = DEFAULT_ROSTER_60.find((m) => m.npm === effectiveStudentId);
      setProfile({
        id: p?.id || user.id,
        npm: effectiveStudentId,
        nim: effectiveStudentId,
        fullName: finalFullName,
        division: finalDivision,
        role: finalRole,
        jabatan: finalJabatan,
        phone: finalPhone,
        studyProgram: finalProdi || effectiveSeed?.study_program || null,
        semester: effectiveSeed?.semester ?? null,
        penerimaan: effectiveSeed?.penerimaan ?? null,
        bio: finalBio,
        avatarUrl: finalAvatar,
      });
      setEditFullName(finalFullName);
      setEditPhone(finalPhone || '');
      setEditStudyProgram(finalProdi || '');
      setEditBio(finalBio || '');
    } catch {
      if (myOverride || localExtra) {
        setProfile((prev) => ({
          ...prev,
          fullName: myOverride?.full_name || localExtra?.full_name || prev.fullName,
          division: myOverride?.division || prev.division,
          role: myOverride?.role || prev.role,
          phone: localExtra?.phone || prev.phone,
          studyProgram: localExtra?.study_program || prev.studyProgram,
          bio: localExtra?.bio || prev.bio,
        }));
        if (localExtra?.phone) setEditPhone(localExtra.phone);
        if (localExtra?.study_program) setEditStudyProgram(localExtra.study_program);
        if (localExtra?.bio) setEditBio(localExtra.bio);
      }
    }
  };

  // Simpan Pengaturan Profil Mandiri Anggota
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFullName.trim()) {
      showToast('Nama lengkap tidak boleh kosong.', 'error');
      return;
    }

    setIsSavingProfile(true);
    const cleanNpm = normalizeStudentId(profile.npm || profile.nim || user.npm || user.nim);
    const updatedData = {
      full_name: editFullName.trim(),
      phone: editPhone.trim() || null,
      study_program: editStudyProgram.trim() || null,
      bio: editBio.trim() || null,
    };

    try {
      // 1. Simpan ke local storage secara permanen (Primary Cache agar aman saat refresh)
      try {
        localStorage.setItem('simak_profile_extra_' + user.id, JSON.stringify(updatedData));
        if (cleanNpm) {
          localStorage.setItem('simak_profile_extra_' + cleanNpm, JSON.stringify(updatedData));
        }

        // Update whitelist overrides agar sinkron ke seluruh modul
        const rawOv = localStorage.getItem('simak_whitelist_overrides');
        let ovMap: Record<string, any> = {};
        if (rawOv) ovMap = JSON.parse(rawOv);
        ovMap[cleanNpm] = {
          ...(ovMap[cleanNpm] || {}),
          full_name: editFullName.trim(),
          phone: editPhone.trim() || null,
          study_program: editStudyProgram.trim() || null,
          bio: editBio.trim() || null,
        };
        localStorage.setItem('simak_whitelist_overrides', JSON.stringify(ovMap));

        // Update session jika nama berubah
        const rawSession = localStorage.getItem('simak_user_session');
        if (rawSession) {
          const sess = JSON.parse(rawSession);
          sess.fullName = editFullName.trim();
          localStorage.setItem('simak_user_session', JSON.stringify(sess));
        }
      } catch (lsErr) {
        console.warn('Gagal menyimpan cache profil lokal:', lsErr);
      }

      // 2. Sinkronisasi ke Supabase jika bukan demo
      if (!user.id.startsWith('demo-')) {
        try {
          // Update berdasarkan id
          await (supabase.from('profiles') as any).update({
            full_name: editFullName.trim(),
            phone: editPhone.trim() || null,
            study_program: editStudyProgram.trim() || null,
            bio: editBio.trim() || null,
          }).eq('id', user.id);

          // Update juga berdasarkan npm jika ada
          if (cleanNpm) {
            await (supabase.from('profiles') as any).update({
              full_name: editFullName.trim(),
              phone: editPhone.trim() || null,
              study_program: editStudyProgram.trim() || null,
              bio: editBio.trim() || null,
            }).or(identityFilter(['npm', cleanNpm], ['nim', cleanNpm]));

            // Update member_evaluations agar sinkron di leaderboard & rapor
            await (supabase.from('member_evaluations') as any).update({
              full_name: editFullName.trim(),
            }).or(identityFilter(['user_id', user.id], ['npm', cleanNpm]));
          }
        } catch (dbErr) {
          console.warn('Supabase sync note:', dbErr);
        }
      }

      setProfile((prev) => ({
        ...prev,
        fullName: editFullName.trim(),
        phone: editPhone.trim() || null,
        studyProgram: editStudyProgram.trim() || null,
        bio: editBio.trim() || null,
      }));

      // Siarkan pembaruan profil ke Realtime WebSocket Mesh & database Supabase
      try {
        await syncMemberUpdate({
          npm: cleanNpm || user.npm || user.nim || '',
          nim: user.nim || cleanNpm,
          fullName: editFullName.trim(),
          division: profile.division,
          role: (profile.role as any) || 'member',
        });
      } catch (syncErr) {
        console.warn('Gagal sync member update:', syncErr);
      }

      showToast('Profil Anda berhasil diperbarui dan tersimpan permanen!', 'success');
      setShowProfileModal(false);
      fetchProfile();
      fetchEvaluation();
    } catch (err: any) {
      showToast(err.message || 'Gagal menyimpan pembaruan profil.', 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Fetch Leaderboard Keaktifan untuk Anggota & BPH (Tersimpan Permanen di Supabase & Local Cache)
  const fetchLeaderboard = async () => {
    setIsLoadingLeaderboard(true);
    let overrides: Record<string, any> = {};
    try {
      const rawOv = localStorage.getItem('simak_whitelist_overrides');
      if (rawOv) overrides = JSON.parse(rawOv);
    } catch {}

    // Tarik authorized_members dari Supabase agar editan divisi/jabatan dari Laptop langsung sinkron ke HP
    try {
      const { data: authCloud } = await supabase.from('authorized_members').select('*');
      if (authCloud && authCloud.length > 0) {
        for (const am of authCloud as any[]) {
          const cleanId = normalizeStudentId(am.npm || am.nim);
          if (!cleanId) continue;
          overrides[cleanId] = {
            ...(overrides[cleanId] || {}),
            full_name: am.full_name || overrides[cleanId]?.full_name,
            division: am.division || overrides[cleanId]?.division,
            role: am.role || overrides[cleanId]?.role,
            ...(am.jabatan ? { jabatan: am.jabatan } : {}),
            ...(am.study_program ? { study_program: am.study_program } : {}),
            ...(am.semester ? { semester: am.semester } : {}),
            ...(am.gender ? { gender: am.gender } : {}),
            ...(am.penerimaan ? { penerimaan: am.penerimaan } : {}),
          };
        }
        try {
          localStorage.setItem('simak_whitelist_overrides', JSON.stringify(overrides));
        } catch {}
      }
    } catch {}

    const applyOverrides = (list: MemberEvaluation[]): MemberEvaluation[] => {
      return list.map((item) => {
        const cleanId = normalizeStudentId(item.npm || item.nim);
        const ov = overrides[cleanId];
        if (ov) {
          return {
            ...item,
            full_name: ov.full_name || item.full_name,
            division: ov.division || item.division,
            role: ov.role || item.role,
            jabatan: ov.jabatan || item.jabatan,
            study_program: ov.study_program || item.study_program,
            semester: ov.semester ?? item.semester,
            gender: ov.gender || item.gender,
            penerimaan: ov.penerimaan ?? item.penerimaan,
          };
        }
        return item;
      });
    };

    try {
      const cloudData = await fetchEvaluationsCloud();
      const { data } = await supabase
        .from('member_evaluations')
        .select('*')
        .order('total_points', { ascending: false });

      const officialNpmSet = new Set(DEFAULT_ROSTER_60.map((m) => m.npm));
      const lbMap = new Map<string, any>();
      for (const item of DEFAULT_SAMPLE_LEADERBOARD) {
        const key = normalizeStudentId(item.npm || item.nim) || item.user_id;
        if (key) lbMap.set(key, item);
      }
      if (cloudData && cloudData.length > 0) {
        for (const item of cloudData as any[]) {
          const key = normalizeStudentId(item.npm || item.nim) || item.user_id;
          if (key && officialNpmSet.has(key)) {
            lbMap.set(key, { ...(lbMap.get(key) || {}), ...item });
          }
        }
      }
      if (data && data.length > 0) {
        for (const item of data as any[]) {
          const key = normalizeStudentId(item.npm || item.nim) || item.user_id;
          if (!key || !lbMap.has(key)) continue;
          const prev = lbMap.get(key)!;
          lbMap.set(key, {
            ...prev,
            total_points: item.total_points ?? prev.total_points,
            attendance_percentage: item.attendance_percentage ?? prev.attendance_percentage,
            predicate: item.predicate || prev.predicate,
            avatar_url: item.avatar_url || prev.avatar_url,
          });
        }
      }
      const baseList = Array.from(lbMap.values());

      const mapped: MemberEvaluation[] = baseList.map((d: any) => ({
        ...d,
        npm: d.npm || d.nim || '-',
        nim: d.npm || d.nim || '-',
      }));
      let localAllAtt: any[] = [];
      try {
        const rawAll = localStorage.getItem('simak_all_attendances');
        if (rawAll) localAllAtt = filterDeletedAttendances(JSON.parse(rawAll));
      } catch {}

      try {
        const { data: supaAtts } = await supabase
          .from('attendances')
          .select('id, user_id, event_id, status, verified, scanned_at');
        if (supaAtts && supaAtts.length > 0) {
          for (const sa of supaAtts as any[]) {
            if (LEGACY_DUMMY_EVENT_IDS.has(sa.event_id)) continue;
            if (
              !String(sa.id || '').startsWith('seed-') &&
              !String(sa.event_id || '').startsWith('bph-nilai-seed-') &&
              String(sa.scanned_at || '') < '2026-11-30T07:00:00'
            ) {
              continue;
            }
            if (!localAllAtt.some((la) => la.id === sa.id || (la.user_id === sa.user_id && la.event_id === sa.event_id))) {
              localAllAtt.push(sa);
            }
          }
          localAllAtt = filterDeletedAttendances(
        localAllAtt.filter((a: any) => {
          if (
            !String(a.id || '').startsWith('seed-') &&
            !String(a.event_id || '').startsWith('bph-nilai-seed-') &&
            String(a.scanned_at || '') < '2026-11-30T07:00:00'
          ) {
            return false;
          }
          return true;
        })
      );
        }
      } catch {}

      for (const sa of DEFAULT_SEEDED_ATTENDANCES_60) {
        const exists = localAllAtt.some(
          (la) =>
            la.id === sa.id ||
            (la.event_id === sa.event_id &&
              (la.user_id === sa.user_id ||
                normalizeStudentId(la.npm || la.nim || la.member_npm) === sa.npm))
        );
        if (!exists) {
          localAllAtt.push(sa);
        }
      }
      localAllAtt = filterDeletedAttendances(
        localAllAtt.filter((a: any) => {
          if (
            !String(a.id || '').startsWith('seed-') &&
            !String(a.event_id || '').startsWith('bph-nilai-seed-') &&
            String(a.scanned_at || '') < '2026-11-30T07:00:00'
          ) {
            return false;
          }
          return true;
        })
      );

      let eventOverridesForLb: Record<string, any> = {};
      try {
        const rawEvOv = localStorage.getItem('simak_events_overrides');
        if (rawEvOv) eventOverridesForLb = JSON.parse(rawEvOv);
      } catch {}
      const eventPool = new Map<string, EventType>();
      const poolByTitle = new Map<string, string>();
      const addEventToPool = (ev: any, overwrite = true) => {
        if (!ev?.id) return;
        const titleKey = String(ev.title || '').trim().toLowerCase();
        if (eventPool.has(ev.id)) {
          if (overwrite) eventPool.set(ev.id, { ...(eventPool.get(ev.id) as any), ...ev });
          return;
        }
        if (titleKey && poolByTitle.has(titleKey)) {
          const existingId = poolByTitle.get(titleKey)!;
          if (overwrite) eventPool.set(existingId, { ...(eventPool.get(existingId) as any), ...ev, id: existingId });
          return;
        }
        eventPool.set(ev.id, ev);
        if (titleKey) poolByTitle.set(titleKey, ev.id);
      };
      for (const ev of DEFAULT_SAMPLE_EVENTS) addEventToPool(ev, false);
      for (const ev of events) addEventToPool(ev, true);
      for (const ev of Object.values(eventOverridesForLb) as any[]) addEventToPool(ev, true);
      try {
        const { data: latestDbEvents } = await supabase
          .from('events')
          .select('id, title, category, event_date, points, is_active, qr_token, require_location, location_name, target_lat, target_lng, radius_meters');
        if (Array.isArray(latestDbEvents)) {
          for (const ev of latestDbEvents as any[]) addEventToPool(ev, true);
        }
      } catch {}
      const activeEvList = filterDeletedEvents(
        Array.from(eventPool.values()).filter((ev: any) => {
          if (ev.category === 'mubes-system' || LEGACY_DUMMY_EVENT_IDS.has(ev.id)) return false;
          if (ev.qr_token === 'GENBI-ZCZRB9') return false;
          return true;
        })
      );
      const eventMap = new Map(activeEvList.map((ev) => [ev.id, ev]));
      const eventByTitleMap = new Map(
        activeEvList.map((ev) => [ev.title.trim().toLowerCase(), ev])
      );
      const validEventIds = new Set(activeEvList.map((ev) => ev.id));
      const totalAgendaCount = Math.max(1, activeEvList.length);

      const finalLb = applyEvaluationsOverrides(applyOverrides(mapped))
        .filter((m) => !isSuperAdminAccount(m))
        .map((rawM) => {
          const m = sanitizeMemberIdentity(rawM);
          const cleanNpm = normalizeStudentId(m.npm || m.nim);
          const allUserAtts = localAllAtt.filter(
            (a) =>
              a.user_id === m.user_id ||
              (cleanNpm && normalizeStudentId(a.npm || a.nim || a.member_npm) === cleanNpm)
          );
          const eventAtts = allUserAtts.filter((a) => {
            if (String(a.event_id || '').startsWith('bph-nilai-')) return false;
            if (validEventIds.size === 0 || validEventIds.has(a.event_id) || a.status === 'delegasi') return true;
            return Boolean(a.event_title && eventByTitleMap.has(String(a.event_title).trim().toLowerCase()));
          });
          const bonusAtts = allUserAtts.filter((a) => String(a.event_id || '').startsWith('bph-nilai-'));

          if (activeEvList.length > 0) {
            const uniqueByEvent = new Map<string, any>();
            for (const a of eventAtts) {
              const matchedEv =
                eventMap.get(a.event_id) ||
                (a.event_title ? eventByTitleMap.get(String(a.event_title).trim().toLowerCase()) : undefined);
              const dedupKey = matchedEv?.id || a.event_id;
              if (!uniqueByEvent.has(dedupKey)) uniqueByEvent.set(dedupKey, a);
            }
            let rSeluruhHadir = 0;
            let rIzin = 0;
            let rSakit = 0;
            let rDelegasi = 0;
            let rKeaktifan = 0;
            let rAlfa = 0;
            let rPoints = 0;
            const pSettings = getPointSettings();
            const izinSakitPts = pSettings.izinSakitPoints ?? 30;
            uniqueByEvent.forEach((a) => {
              if (a.status === 'alfa') {
                rAlfa += 1;
              } else if (a.verified) {
                if (a.status === 'izin') {
                  rIzin += 1;
                  rPoints += izinSakitPts;
                } else if (a.status === 'sakit') {
                  rSakit += 1;
                  rPoints += izinSakitPts;
                } else if (a.status === 'delegasi') {
                  rDelegasi += 1;
                  const evObj =
                    eventMap.get(a.event_id) ||
                    (a.event_title ? eventByTitleMap.get(String(a.event_title).trim().toLowerCase()) : undefined);
                  const pts = Number(evObj?.points ?? a.event_points ?? pSettings.delegasiPoints);
                  rPoints += pts;
                } else if (a.status === 'hadir') {
                  rSeluruhHadir += 1;
                  const evObj =
                    eventMap.get(a.event_id) ||
                    (a.event_title ? eventByTitleMap.get(String(a.event_title).trim().toLowerCase()) : undefined);
                  const pts = Number(evObj?.points ?? a.event_points ?? pSettings.defaultEventPoints);
                  rPoints += pts;
                }
              }
            });
            const uniqueBonus = new Map<string, any>();
            for (const b of bonusAtts) {
              const bKey = b.id || b.event_id;
              if (bKey && !uniqueBonus.has(bKey)) uniqueBonus.set(bKey, b);
            }
            uniqueBonus.forEach((b) => {
              rKeaktifan += 1;
              rPoints += Number(b.event_points ?? 100);
            });
            rPoints = Math.max(0, rPoints);

            const rHadir = rSeluruhHadir + rDelegasi;
            const rPct = Math.min(100, Math.round((rHadir / totalAgendaCount) * 100));
            const rPred: EvaluationPredicate = computeEvaluationPredicate(rPoints, rPct);
            return {
              ...m,
              total_points: rPoints,
              total_hadir: rHadir,
              total_izin: rIzin,
              total_sakit: rSakit,
              total_alfa: rAlfa,
              seluruh_hadir: rSeluruhHadir,
              delegasi_count: rDelegasi,
              keaktifan_count: rKeaktifan,
              attendance_percentage: rPct,
              predicate: rPred,
            };
          }
          return m;
        })
        .sort((a, b) => b.total_points - a.total_points);
      setLeaderboard(finalLb);
      localStorage.setItem('simak_leaderboard_cache', JSON.stringify(finalLb));

      // Sinkronkan juga kartu Evaluasi & Poin user yang sedang login agar 100% cocok dengan presensi aktif
      const cleanMyNpm = normalizeStudentId(user.npm || user.nim || '');
      const myFreshEval = finalLb.find(
        (m) =>
          m.user_id === user.id ||
          (cleanMyNpm && normalizeStudentId(m.npm || m.nim) === cleanMyNpm)
      );
      if (myFreshEval) {
        setEvaluation(myFreshEval);
        try {
          localStorage.setItem('simak_eval_' + user.id, JSON.stringify(myFreshEval));
          if (cleanMyNpm && cleanMyNpm !== user.id) {
            localStorage.setItem('simak_eval_' + cleanMyNpm, JSON.stringify(myFreshEval));
          }
          // Samakan cache override agar tidak menahan poin lama saat event diedit/direkonsiliasi
          const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
          const ovMap: Record<string, any> = rawOv ? JSON.parse(rawOv) : {};
          const existingOv = ovMap[cleanMyNpm] || ovMap[user.id];
          if (!existingOv?.updated_at) {
            const freshOverride = { ...myFreshEval };
            delete (freshOverride as any).updated_at;
            if (cleanMyNpm) ovMap[cleanMyNpm] = freshOverride;
            ovMap[user.id] = freshOverride;
            localStorage.setItem(EVALUATIONS_OVERRIDES_KEY, JSON.stringify(ovMap));
          }
        } catch {}
      }
    } catch {
      const cached = localStorage.getItem('simak_leaderboard_cache');
      if (cached) {
        setLeaderboard(
          applyEvaluationsOverrides(applyOverrides(JSON.parse(cached)))
            .filter((m) => !isSuperAdminAccount(m))
            .map((m) => sanitizeMemberIdentity(m))
        );
      } else {
        setLeaderboard(
          applyEvaluationsOverrides(applyOverrides(DEFAULT_SAMPLE_LEADERBOARD))
            .filter((m) => !isSuperAdminAccount(m))
            .map((m) => sanitizeMemberIdentity(m))
        );
      }
    } finally {
      setIsLoadingLeaderboard(false);
    }
  };

  // 2. Fetch Evaluasi Keaktifan secara independen (Supabase View + Local Persistence + Overrides)
  const fetchEvaluation = async () => {
    let localOverride: any = null;
    try {
      const rawOv = localStorage.getItem(EVALUATIONS_OVERRIDES_KEY);
      if (rawOv) {
        const ovMap = JSON.parse(rawOv);
        const cleanId = normalizeStudentId(user.npm || user.nim || profile.npm);
        localOverride = ovMap[cleanId] || ovMap[user.id];
      }
    } catch {}
    if (!localOverride) {
      try {
        const rawLocal = localStorage.getItem('simak_eval_' + user.id);
        if (rawLocal) localOverride = JSON.parse(rawLocal);
      } catch {}
    }

    try {
      const { data: evalData } = await supabase
        .from('member_evaluations')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      const ev = evalData as any;
      if (ev) {
        let loadedEval: MemberEvaluation = {
          user_id: user.id,
          npm: ev.npm || ev.nim || profile.npm,
          nim: ev.npm || ev.nim || profile.npm,
          email: ev.email || null,
          full_name: ev.full_name || profile.fullName,
          division: ev.division || (profile.division as any),
          role: ev.role || profile.role,
          avatar_url: ev.avatar_url || (() => {
            try {
              return localStorage.getItem('simak_avatar_' + user.id) || null;
            } catch {
              return null;
            }
          })(),
          total_points: Number(ev.total_points ?? 0),
          total_hadir: Number(ev.total_hadir ?? 0),
          total_izin: Number(ev.total_izin ?? 0),
          total_alfa: Number(ev.total_alfa ?? 0),
          attendance_percentage: Number(ev.attendance_percentage ?? 0),
          predicate: ev.predicate || 'Anggota Baru',
        };

        if (localOverride) {
          const isManualOverride = Boolean(localOverride.updated_at);
          const cloudHasNoPoints =
            Number(ev.total_points ?? 0) === 0 && Number(localOverride.total_points ?? 0) > 0;
          if (isManualOverride || cloudHasNoPoints) {
            loadedEval = {
              ...loadedEval,
              total_points: localOverride.total_points ?? loadedEval.total_points,
              total_hadir: localOverride.total_hadir ?? loadedEval.total_hadir,
              attendance_percentage:
                localOverride.attendance_percentage ?? loadedEval.attendance_percentage,
              predicate: localOverride.predicate || loadedEval.predicate,
            };
          }
        }

        const safeEval = sanitizeMemberIdentity(loadedEval);
        setEvaluation(safeEval);
        localStorage.setItem('simak_eval_' + user.id, JSON.stringify(safeEval));
      } else if (localOverride) {
        const safeOverride = sanitizeMemberIdentity(localOverride);
        setEvaluation(safeOverride);
        localStorage.setItem('simak_eval_' + user.id, JSON.stringify(safeOverride));
      } else {
        const cached = localStorage.getItem('simak_eval_' + user.id);
        if (cached) {
          setEvaluation(sanitizeMemberIdentity(JSON.parse(cached)));
        }
      }
    } catch {
      if (localOverride) {
        const safeOverride = sanitizeMemberIdentity(localOverride);
        setEvaluation(safeOverride);
        localStorage.setItem('simak_eval_' + user.id, JSON.stringify(safeOverride));
      } else {
        const cached = localStorage.getItem('simak_eval_' + user.id);
        if (cached) {
          setEvaluation(sanitizeMemberIdentity(JSON.parse(cached)));
        }
      }
    }
  };

  // 3. Fetch Agenda Terjadwal (events aktif dengan dukungan overrides lokal, cloud api & realtime sync)
  const fetchEvents = async () => {
    try {
      const { data: eventData } = await supabase
        .from('events')
        .select('*')
        .order('event_date', { ascending: false });

      const cloudEvents = await fetchEventsCloud();

      let eventOverrides: Record<string, any> = {};
      try {
        const raw = localStorage.getItem('simak_events_overrides');
        if (raw) eventOverrides = JSON.parse(raw);
      } catch {}

      const base = (eventData && eventData.length > 0)
        ? eventData
        : (cloudEvents && cloudEvents.length > 0)
        ? cloudEvents
        : DEFAULT_SAMPLE_EVENTS;

      const merged = base.map((ev: any) => {
        const ov = eventOverrides[ev.id];
        return ov ? { ...ev, ...ov } : ev;
      });

      const sameEvent = (a: any, b: any) =>
        a.id === b.id ||
        (a.qr_token && b.qr_token && String(a.qr_token).toUpperCase() === String(b.qr_token).toUpperCase()) ||
        (a.title && b.title && String(a.title).trim().toLowerCase() === String(b.title).trim().toLowerCase());

      if (cloudEvents && cloudEvents.length > 0) {
        for (const ce of cloudEvents) {
          if (!merged.some((e: any) => sameEvent(e, ce))) {
            merged.unshift(ce);
          }
        }
      }

      for (const [ovId, ovEv] of Object.entries(eventOverrides)) {
        if (!merged.some((e: any) => e.id === ovId || sameEvent(e, ovEv))) {
          merged.unshift(ovEv);
        }
      }

      const normalizedList = merged
        .filter((ev: any) => {
          if (ev.category === 'mubes-system' || LEGACY_DUMMY_EVENT_IDS.has(ev.id)) return false;
          if (ev.qr_token === 'GENBI-ZCZRB9') return false;
          if (String(ev.title || '').trim().toUpperCase() === 'GENPEKA' && Number(ev.points || 0) < 50) return false;
          return true;
        })
        .map(normalizeBphEvent);
      for (const bphEv of DEFAULT_SAMPLE_EVENTS) {
        if (!normalizedList.some((e: any) => sameEvent(e, bphEv))) {
          normalizedList.push(bphEv);
        }
      }
      const activeEvents = filterDeletedEvents(normalizedList as EventType[]).sort(
        (a: any, b: any) => new Date(b.event_date || 0).getTime() - new Date(a.event_date || 0).getTime()
      );
      setEvents(activeEvents);
      // Cek dan jadwalkan pengingat otomatis jika ada agenda dalam 24 jam ke depan
      checkUpcomingAgendaReminders(activeEvents);
    } catch {
      let eventOverrides: Record<string, any> = {};
      try {
        const raw = localStorage.getItem('simak_events_overrides');
        if (raw) eventOverrides = JSON.parse(raw);
      } catch {}

      let cloudEvents: EventType[] | null = null;
      try {
        cloudEvents = await fetchEventsCloud();
      } catch {}

      const baseList = (cloudEvents && cloudEvents.length > 0) ? cloudEvents : DEFAULT_SAMPLE_EVENTS;
      const merged = baseList.map((ev: any) => {
        const ov = eventOverrides[ev.id];
        return ov ? { ...ev, ...ov } : ev;
      });

      const sameEvent = (a: any, b: any) =>
        a.id === b.id ||
        (a.qr_token && b.qr_token && String(a.qr_token).toUpperCase() === String(b.qr_token).toUpperCase()) ||
        (a.title && b.title && String(a.title).trim().toLowerCase() === String(b.title).trim().toLowerCase());

      if (cloudEvents && cloudEvents.length > 0) {
        for (const ce of cloudEvents) {
          if (!merged.some((e: any) => sameEvent(e, ce))) {
            merged.unshift(ce);
          }
        }
      }

      for (const [ovId, ovEv] of Object.entries(eventOverrides)) {
        if (!merged.some((e: any) => e.id === ovId || sameEvent(e, ovEv))) {
          merged.unshift(ovEv);
        }
      }

      const normalizedList = merged
        .filter((ev: any) => {
          if (ev.category === 'mubes-system' || LEGACY_DUMMY_EVENT_IDS.has(ev.id)) return false;
          if (ev.qr_token === 'GENBI-ZCZRB9') return false;
          if (String(ev.title || '').trim().toUpperCase() === 'GENPEKA' && Number(ev.points || 0) < 50) return false;
          return true;
        })
        .map(normalizeBphEvent);
      for (const bphEv of DEFAULT_SAMPLE_EVENTS) {
        if (!normalizedList.some((e: any) => sameEvent(e, bphEv))) {
          normalizedList.push(bphEv);
        }
      }
      const activeEvents = filterDeletedEvents(normalizedList as EventType[]).sort(
        (a: any, b: any) => new Date(b.event_date || 0).getTime() - new Date(a.event_date || 0).getTime()
      );
      setEvents(activeEvents);
    }
  };

  // 4. Fetch Riwayat Kehadiran Anggota (Sinkron Supabase + Cache Offline)
  const fetchAttendances = async () => {
    try {
      const { data: attData } = await supabase
        .from('attendances')
        .select('id, event_id, status, proof_url, verified, scanned_at')
        .eq('user_id', user.id)
        .order('scanned_at', { ascending: false });

      let listToEnrich = (attData as any[]) || [];

      // Gabungkan dengan data lokal di localStorage agar tidak hilang saat reload
      const localSaved = localStorage.getItem('simak_attendances_' + user.id);
      if (localSaved) {
        try {
          const parsed = JSON.parse(localSaved);
          const existingIds = new Set(listToEnrich.map((a: any) => a.id));
          for (const item of parsed) {
            if (!existingIds.has(item.id)) {
              listToEnrich.push(item);
            }
          }
        } catch {}
      }

      // Gabungkan juga dari simak_all_attendances yang cocok dengan user.id atau NPM/NIM
      try {
        const cleanUserNpm = normalizeStudentId(user.npm || user.nim || profile.npm);
        const rawAll = localStorage.getItem('simak_all_attendances');
        if (rawAll) {
          const allList = JSON.parse(rawAll);
          const matched = allList.filter(
            (item: any) =>
              item.user_id === user.id ||
              (cleanUserNpm && normalizeStudentId(item.npm || item.nim) === cleanUserNpm)
          );
          const existingEventIds = new Set(listToEnrich.map((a: any) => a.event_id));
          const existingIds = new Set(listToEnrich.map((a: any) => a.id));
          for (const m of matched) {
            if (!existingIds.has(m.id) && !existingEventIds.has(m.event_id)) {
              listToEnrich.unshift(m);
              existingIds.add(m.id);
              existingEventIds.add(m.event_id);
            }
          }
        }
      } catch {}

      // Gabungkan aktivitas presensi bawaan untuk akun 60 anggota jika event belum tercatat
      const cleanUserNpmForSeed = normalizeStudentId(user.npm || user.nim || '');
      for (const sa of DEFAULT_SEEDED_ATTENDANCES_60) {
        if (
          (sa.user_id === user.id || (cleanUserNpmForSeed && sa.npm === cleanUserNpmForSeed)) &&
          !listToEnrich.some((a: any) => a.event_id === sa.event_id)
        ) {
          listToEnrich.push({
            id: sa.id,
            event_id: sa.event_id,
            status: sa.status,
            proof_url: null,
            verified: sa.verified,
            scanned_at: sa.scanned_at,
            event_title: sa.event_title,
            event_points: sa.event_points,
          });
        }
      }

      // Bersihkan presensi yang ada di blacklist hapus & event dummy lama (GENPEKA 15 poin / dummy UUID)
      listToEnrich = filterDeletedAttendances(listToEnrich).filter((a: any) => {
        if (LEGACY_DUMMY_EVENT_IDS.has(a.event_id)) return false;
        if (String(a.event_title || '').trim().toUpperCase() === 'GENPEKA' && Number(a.event_points || 0) < 50) return false;
        return true;
      });

      if (listToEnrich.length > 0) {
        const eventIds = [...new Set(listToEnrich.map((a: any) => a.event_id))];
        const { data: relatedEvents } = await supabase
          .from('events')
          .select('id, title, points, event_date, category, qr_token')
          .in('id', eventIds);

        const eventMap = new Map(
          (relatedEvents || [])
            .filter((e: any) => !LEGACY_DUMMY_EVENT_IDS.has(e.id) && e.qr_token !== 'GENBI-ZCZRB9')
            .map((e: any) => [e.id, normalizeBphEvent(e)])
        );

        const enriched: AttendanceRecord[] = listToEnrich
          .filter((a: any) => {
            const dbEv: any = eventMap.get(a.event_id);
            if (dbEv && String(dbEv.title || '').trim().toUpperCase() === 'GENPEKA' && Number(dbEv.points || 0) < 50) return false;
            return true;
          })
          .map((a: any) => {
            const ev: any =
              eventMap.get(a.event_id) ||
              events.find((e) => e.id === a.event_id) ||
              DEFAULT_SAMPLE_EVENTS.find((e) => e.id === a.event_id);
            const seedMatch = DEFAULT_SEEDED_ATTENDANCES_60.find((s) => s.id === a.id || s.event_id === a.event_id);
            const fallbackPoints =
              a.status === 'izin' || a.status === 'sakit'
                ? 30
                : a.status === 'alfa'
                ? 0
                : 100;
            const rawPts = Number(ev?.points ?? a.event_points ?? seedMatch?.event_points ?? fallbackPoints);
            const finalPts =
              a.status === 'izin' || a.status === 'sakit'
                ? 30
                : a.status === 'alfa'
                ? 0
                : rawPts < 50
                ? 100
                : rawPts;
            return {
              id: a.id,
              event_id: a.event_id,
              status: a.status,
              proof_url: a.proof_url,
              verified: a.verified,
              scanned_at: a.scanned_at,
              event_title: ev?.title || a.event_title || seedMatch?.event_title || 'Agenda Kegiatan GenBI',
              event_points: finalPts,
              event_date: ev?.event_date || a.event_date || a.scanned_at,
              event_category: ev?.category || a.event_category || (String(a.event_id || '').startsWith('bph-nilai-') ? 'Keaktifan' : 'Proker'),
            };
          });
        setAttendances(enriched);
        localStorage.setItem('simak_attendances_' + user.id, JSON.stringify(enriched));
      } else {
        const cleanUserNpm = normalizeStudentId(user.npm || user.nim || '');
        const seededUserAtts = DEFAULT_SEEDED_ATTENDANCES_60
          .filter((a) => a.user_id === user.id || (cleanUserNpm && a.npm === cleanUserNpm))
          .map((a) => {
            const ev = events.find((e) => e.id === a.event_id) || DEFAULT_SAMPLE_EVENTS.find((e) => e.id === a.event_id);
            return {
              id: a.id,
              event_id: a.event_id,
              status: a.status,
              proof_url: null,
              verified: a.verified,
              scanned_at: a.scanned_at,
              event_title: ev?.title || a.event_title || 'Agenda Kegiatan GenBI',
              event_points: ev?.points || a.event_points || 100,
              event_date: ev?.event_date || a.scanned_at,
              event_category: ev?.category || (String(a.event_id || '').startsWith('bph-nilai-') ? 'Keaktifan' : 'Proker'),
            };
          });
        setAttendances(filterDeletedAttendances(seededUserAtts));
      }
    } catch {
      const localSaved = localStorage.getItem('simak_attendances_' + user.id);
      if (localSaved) {
        try {
          setAttendances(filterDeletedAttendances(JSON.parse(localSaved)));
          return;
        } catch {}
      }
      setAttendances(filterDeletedAttendances(DEFAULT_SAMPLE_ATTENDANCES));
    }
  };

  useEffect(() => {
    fetchProfile();
    fetchEvaluation();
    syncTombstonesFromCloud().finally(() => {
      fetchEvents();
      fetchAttendances();
      fetchLeaderboard();
    });

    const handleSync = (event: any) => {
      const detail = event?.detail;
      if (!detail?.npm) return;
      const cleanTargetId = normalizeStudentId(detail.npm);
      const myCleanId = normalizeStudentId(user.npm || user.nim);

      let localOverrides: Record<string, any> = {};
      try {
        const rawOv = localStorage.getItem('simak_whitelist_overrides');
        if (rawOv) localOverrides = JSON.parse(rawOv);
      } catch {}

      if (detail.npm === 'ALL_SYNC' || cleanTargetId === myCleanId) {
        const ov = localOverrides[myCleanId];
        const updatedName = detail.full_name || detail.fullName || ov?.full_name;
        if (updatedName) {
          setProfile((prev) => ({
            ...prev,
            fullName: updatedName,
            division: detail.division || ov?.division || prev.division,
            role: detail.role || ov?.role || prev.role,
          }));
          user.fullName = updatedName;
        } else {
          fetchProfile();
        }
      }

      setLeaderboard((prev) =>
        prev.map((item) => {
          if (normalizeStudentId(item.npm || item.nim) === cleanTargetId) {
            return {
              ...item,
              full_name: detail.full_name || detail.fullName || item.full_name,
              division: detail.division || detail.division || item.division,
              role: detail.role || item.role,
            };
          }
          return item;
        })
      );
    };

    // Listener Realtime Event & Attendance Sync
    const handleEventSync = (e: any) => {
      const synced = e?.detail;
      if (!synced?.id) return;
      setEvents((prev) => [synced, ...prev.filter((ev) => ev.id !== synced.id)]);
      fetchAttendances();
      fetchEvaluation();
      fetchLeaderboard();
    };

    const handleEventDeleted = (e: any) => {
      const delId = typeof e?.detail === 'string' ? e.detail : e?.detail?.id;
      if (!delId) return;
      setEvents((prev) => prev.filter((ev) => ev.id !== delId));
    };

    const handleAttDeleted = (e: any) => {
      const detail = e?.detail;
      const delId = typeof detail === 'string' ? detail : detail?.id;
      const targetEventId = detail?.eventId;
      const targetUserId = detail?.userId;
      const targetNpm = detail?.npm ? normalizeStudentId(detail.npm) : null;
      const myCleanNpm = normalizeStudentId(user.npm || user.nim || profile.npm);

      // Cek apakah presensi yang dihapus milik user yang sedang aktif
      const isMyAttendance =
        (delId && attendances.some((a) => a.id === delId)) ||
        (targetEventId &&
          ((targetUserId && targetUserId === user.id) ||
           (targetNpm && targetNpm === myCleanNpm)));

      // 1. Bersihkan dari state presensi anggota aktif
      setAttendances((prev) =>
        prev.filter((a) => {
          if (delId && a.id === delId) return false;
          if (targetEventId && a.event_id === targetEventId && isMyAttendance) return false;
          return true;
        })
      );

      // 2. Bersihkan dari local storage sesi anggota
      try {
        const rawLocal = localStorage.getItem('simak_attendances_' + user.id);
        if (rawLocal) {
          const list = JSON.parse(rawLocal);
          const filtered = list.filter((a: any) => {
            if (delId && a.id === delId) return false;
            if (targetEventId && a.event_id === targetEventId && isMyAttendance) return false;
            return true;
          });
          localStorage.setItem('simak_attendances_' + user.id, JSON.stringify(filtered));
        }
        if (myCleanNpm) {
          const rawLocalNpm = localStorage.getItem('simak_attendances_' + myCleanNpm);
          if (rawLocalNpm) {
            const list = JSON.parse(rawLocalNpm);
            const filtered = list.filter((a: any) => {
              if (delId && a.id === delId) return false;
              if (targetEventId && a.event_id === targetEventId && isMyAttendance) return false;
              return true;
            });
            localStorage.setItem('simak_attendances_' + myCleanNpm, JSON.stringify(filtered));
          }
        }
      } catch {}

      // 3. Jika evaluasi baru disertakan, langsung perbarui state evaluasi user jika cocok
      if (detail?.evaluation && isMyAttendance) {
        const safeEval = sanitizeMemberIdentity(detail.evaluation);
        setEvaluation(safeEval);
        try {
          localStorage.setItem('simak_eval_' + user.id, JSON.stringify(safeEval));
        } catch {}
      } else {
        fetchEvaluation();
      }

      fetchLeaderboard();
      fetchAttendances();
    };

    const handleAttVerified = (e: any) => {
      const verifiedId = e?.detail?.id;
      if (!verifiedId) return;
      setAttendances((prev) =>
        prev.map((a) => (a.id === verifiedId ? { ...a, verified: true } : a))
      );
      fetchEvaluation();
      fetchLeaderboard();
    };

    const handleAttSubmittedOrSynced = () => {
      fetchAttendances();
      fetchEvaluation();
      fetchLeaderboard();
    };

    const updateOfflineCount = () => {
      setOfflineQueueCount(getOfflineQueue().length);
    };

    const handleLockSync = (e: any) => {
      const detail = e?.detail;
      if (detail?.eventId) {
        if (detail.is_active === false) {
          setEvents((prev) => prev.filter((ev) => ev.id !== detail.eventId));
        } else {
          fetchEvents();
        }
      }
    };

    const handleAvatarUpdated = (e: any) => {
      const detail = e?.detail;
      if (!detail) return;
      const cleanNpm = normalizeStudentId(detail.npm || '');
      setLeaderboard((prev) =>
        prev.map((item) =>
          item.user_id === detail.userId || (cleanNpm && normalizeStudentId(item.npm || item.nim) === cleanNpm)
            ? { ...item, avatar_url: detail.avatarUrl }
            : item
        )
      );
    };

    const cleanupMesh = initMeshSync({
      onEventMutated: (ev) => {
        handleEventSync({ detail: ev });
      },
      onEventDeleted: (eventId) => {
        handleEventDeleted({ detail: { id: eventId } });
      },
      onAttendanceMutated: () => {
        handleAttSubmittedOrSynced();
      },
      onAttendanceDeleted: (attId, evId, extra) => {
        handleAttDeleted({
          detail: {
            id: attId,
            eventId: evId,
            userId: extra?.userId,
            npm: extra?.npm,
            evaluation: extra?.evaluation,
          },
        });
      },
    });

    window.addEventListener('simak_member_sync', handleSync);
    window.addEventListener('simak_event_sync', handleEventSync);
    window.addEventListener('simak_event_lock_sync', handleLockSync);
    window.addEventListener('simak_event_deleted', handleEventDeleted);
    window.addEventListener('simak_attendance_deleted', handleAttDeleted);
    window.addEventListener('simak_attendance_verified', handleAttVerified);
    window.addEventListener('simak_attendance_submitted', handleAttSubmittedOrSynced);
    window.addEventListener('simak_attendance_sync', handleAttSubmittedOrSynced);
    window.addEventListener('simak_evaluations_sync', handleAttSubmittedOrSynced);
    window.addEventListener('simak_offline_synced', updateOfflineCount);
    window.addEventListener('simak_avatar_updated', handleAvatarUpdated);
    window.addEventListener('online', updateOfflineCount);
    window.addEventListener('offline', updateOfflineCount);

    const cleanupOffline = initOfflineQueueSync(
      async (queued) => {
        if (queued.userId !== user.id) return false;
        try {
          return await syncQueuedAttendance(queued);
        } catch {
          return false;
        }
      },
      (isOnline, queueCount) => {
        setOfflineQueueCount(queueCount);
        if (isOnline && queueCount > 0) {
          showToast(`Sinyal pulih! Memproses ${queueCount} presensi offline...`, 'info');
        }
      }
    );

    return () => {
      cleanupMesh();
      cleanupOffline();
      window.removeEventListener('simak_member_sync', handleSync);
      window.removeEventListener('simak_event_sync', handleEventSync);
      window.removeEventListener('simak_event_lock_sync', handleLockSync);
      window.removeEventListener('simak_event_deleted', handleEventDeleted);
      window.removeEventListener('simak_attendance_deleted', handleAttDeleted);
      window.removeEventListener('simak_attendance_verified', handleAttVerified);
      window.removeEventListener('simak_attendance_submitted', handleAttSubmittedOrSynced);
      window.removeEventListener('simak_attendance_sync', handleAttSubmittedOrSynced);
      window.removeEventListener('simak_evaluations_sync', handleAttSubmittedOrSynced);
      window.removeEventListener('simak_offline_synced', updateOfflineCount);
      window.removeEventListener('simak_avatar_updated', handleAvatarUpdated);
      window.removeEventListener('online', updateOfflineCount);
      window.removeEventListener('offline', updateOfflineCount);
    };
  }, [user.id, user.role, user.division]);

  // Sinkronkan jumlah Hadir, Izin Resmi, Alfa & Persentase Kehadiran secara akurat dari agenda + riwayat nyata
  useEffect(() => {
    if (events.length === 0) return;

    const eventMap = new Map(events.map((ev) => [ev.id, ev]));
    const eventByTitleMap = new Map(
      events.map((ev) => [ev.title.trim().toLowerCase(), ev])
    );
    const uniqueByEvent = new Map<string, AttendanceRecord>();
    let bonusPoints = 0;
    for (const att of attendances) {
      if (!att.event_id) continue;
      if (String(att.event_id).startsWith('bph-nilai-')) {
        bonusPoints += Number(att.event_points ?? 0);
        continue;
      }
      const matchedEv =
        eventMap.get(att.event_id) ||
        (att.event_title ? eventByTitleMap.get(att.event_title.trim().toLowerCase()) : undefined);
      if (!matchedEv && att.status !== 'delegasi') continue;
      const dedupKey = matchedEv?.id || att.event_id;
      if (!uniqueByEvent.has(dedupKey)) {
        uniqueByEvent.set(dedupKey, att);
      }
    }

    let realHadir = 0;
    let realIzin = 0;
    let realSakit = 0;
    let realAlfa = 0;
    let realPoints = bonusPoints;
    const pSettings = getPointSettings();
    const izinSakitPts = pSettings.izinSakitPoints ?? 30;
    uniqueByEvent.forEach((att) => {
      if (att.status === 'alfa') {
        realAlfa += 1;
      } else if (att.verified) {
        if (att.status === 'izin') {
          realIzin += 1;
          realPoints += izinSakitPts;
        } else if (att.status === 'sakit') {
          realSakit += 1;
          realPoints += izinSakitPts;
        } else if (att.status === 'hadir' || att.status === 'delegasi') {
          realHadir += 1;
          const evObj =
            eventMap.get(att.event_id) ||
            (att.event_title ? eventByTitleMap.get(att.event_title.trim().toLowerCase()) : undefined);
          realPoints += Number(
            evObj?.points ??
              att.event_points ??
              (att.status === 'delegasi' ? getPointSettings().delegasiPoints : getPointSettings().defaultEventPoints)
          );
        }
      }
    });
    realPoints = Math.max(0, realPoints);

    const realPercentage = Math.min(100, Math.round((realHadir / Math.max(1, events.length)) * 100));

    setEvaluation((prev) => {
      const nextPoints = attendances.length > 0 ? realPoints : prev.total_points;
      const realPredicate: EvaluationPredicate = computeEvaluationPredicate(nextPoints, realPercentage);

      if (
        prev.total_points === nextPoints &&
        prev.total_hadir === realHadir &&
        prev.total_izin === realIzin &&
        prev.total_sakit === realSakit &&
        prev.total_alfa === realAlfa &&
        prev.attendance_percentage === realPercentage &&
        prev.predicate === realPredicate
      ) {
        return prev;
      }
      const nextEval: MemberEvaluation = {
        ...prev,
        total_points: nextPoints,
        total_hadir: realHadir,
        total_izin: realIzin,
        total_sakit: realSakit,
        total_alfa: realAlfa,
        attendance_percentage: realPercentage,
        predicate: realPredicate,
      };
      try {
        localStorage.setItem('simak_eval_' + user.id, JSON.stringify(nextEval));
      } catch {}
      return nextEval;
    });

    const myCleanNpm = normalizeStudentId(user.npm || user.nim || profile.npm);
    setLeaderboard((prev) =>
      prev
        .map((item) => {
          const isMe =
            item.user_id === user.id ||
            (myCleanNpm && normalizeStudentId(item.npm || item.nim) === myCleanNpm);
          if (!isMe) return item;
          const nextPoints = attendances.length > 0 ? realPoints : item.total_points;
          const rPred: EvaluationPredicate = computeEvaluationPredicate(nextPoints, realPercentage);
          return {
            ...item,
            total_points: nextPoints,
            total_hadir: realHadir,
            total_izin: realIzin,
            total_alfa: realAlfa,
            attendance_percentage: realPercentage,
            predicate: rPred,
          };
        })
        .sort((a, b) => b.total_points - a.total_points)
    );
  }, [events, attendances, user.id]);

  // Sinkronkan ulang seluruh klasemen 60 anggota ketika daftar agenda aktif selesai dimuat
  useEffect(() => {
    if (events.length > 0) {
      fetchLeaderboard();
    }
  }, [events.length]);

  // Handler Sinkronisasi Manual Antrean Offline
  const handleManualSyncQueue = async () => {
    setIsSyncingQueue(true);
    try {
      const processed = await flushOfflineQueue(async (queued) => {
        if (queued.userId !== user.id) return false;
        try {
          return await syncQueuedAttendance(queued);
        } catch {
          return false;
        }
      });
      setOfflineQueueCount(getOfflineQueue().length);
      if (processed > 0) {
        showToast(`Berhasil mensinkronkan ${processed} data presensi offline!`, 'success');
      } else {
        showToast('Antrean sedang diproses atau sudah kosong.', 'info');
      }
    } catch {
      showToast('Gagal memproses antrean offline.', 'error');
    } finally {
      setIsSyncingQueue(false);
    }
  };

  // Timer QR dinamis anti-titip absen
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (showQrModal) {
      interval = setInterval(() => {
        setQrCodeTimer((prev) => (prev > 1 ? prev - 1 : 45));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [showQrModal]);

  // Handler Scan dari File Foto Kamera HP / Galeri (Bisa berjalan di browser HP tanpa kendala HTTPS)
  const handleScanFromImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setScannerMessage({
        type: 'error',
        text: 'Ukuran foto barcode melebihi 10 MB. Silakan pilih foto dengan resolusi lebih wajar.',
      });
      e.target.value = '';
      return;
    }

    if (!file.type.startsWith('image/')) {
      setScannerMessage({
        type: 'error',
        text: 'Berkas yang dipilih harus berupa gambar foto.',
      });
      e.target.value = '';
      return;
    }

    setIsScanningImage(true);
    setScannerMessage(null);
    try {
      const html5QrCode = new Html5Qrcode('qr-reader-file-temp');
      const decodedText = await html5QrCode.scanFile(file, true);
      html5QrCode.clear();
      handleProcessAttendanceToken(decodedText);
    } catch {
      setScannerMessage({
        type: 'error',
        text: 'Tidak dapat mendeteksi barcode pada foto yang diambil. Pastikan QR code terlihat jelas dan tidak blur, atau masukkan kode token secara manual.',
      });
    } finally {
      setIsScanningImage(false);
      e.target.value = '';
    }
  };

  // Hentikan streaming kamera dan bersihkan scanner
  const stopCameraScanner = async () => {
    if (qrScannerRef.current) {
      try {
        if (qrScannerRef.current.isScanning) {
          await qrScannerRef.current.stop();
        }
      } catch {}
      try {
        qrScannerRef.current.clear();
      } catch {}
      qrScannerRef.current = null;
    }
    setIsCameraActive(false);
    setIsCameraStarting(false);
  };

  // Update Password / PIN Mandiri Anggota
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 4) {
      showToast('PIN / Password baru minimal 4 karakter!', 'warning');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Konfirmasi PIN baru tidak cocok dengan PIN baru!', 'warning');
      return;
    }

    setIsUpdatingPassword(true);
    const cleanId = normalizeStudentId(user.npm || user.nim);

    try {
      const res = await changeUserPin(
        cleanId,
        oldPassword || 'genbi123',
        newPassword,
        user.fullName
      );

      if (!res.success) {
        showToast(res.message, 'error');
        return;
      }

      showToast(res.message, 'success');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordForm(false);
    } catch (err: any) {
      showToast('Gagal memperbarui PIN: ' + (err.message || 'Terjadi kesalahan'), 'error');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Toggle / Test Web Push Notification PWA
  const handleTogglePushNotification = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser ini belum mendukung Web Push Notification.', 'error');
      return;
    }

    const currentPermission = Notification.permission;

    if (currentPermission === 'denied') {
      showToast('Izin notifikasi diblokir browser. Buka setelan browser / info situs untuk mengizinkan notifikasi.', 'error');
      return;
    }

    if (currentPermission === 'granted') {
      // Jika sudah diizinkan, kirimkan notifikasi tes ke PWA perangkat
      await sendWebNotification('Pengingat SIMAK GENBI Aktif 🔔', {
        body: 'Notifikasi presensi Anda aktif dan siap menerima jadwal kegiatan resmi.',
        icon: '/logo-genbi.png',
      });
      setIsPushEnabled(true);
      showToast('Notifikasi PWA aktif! Tes notifikasi telah dikirim ke perangkat Anda.', 'info');
      return;
    }

    // Jika belum diizinkan (default), minta izin
    const res = await requestNotificationPermission();
    if (res.granted) {
      setIsPushEnabled(true);
      showToast('Notifikasi pengingat agenda resmi berhasil diaktifkan!', 'success');
    } else {
      showToast('Izin notifikasi tidak diizinkan oleh pengguna.', 'error');
    }
  };

  // Share Agenda ke WhatsApp Broadcast
  const handleShareWhatsApp = (ev: EventType) => {
    const dateFormatted = formatDateTimeWIB(ev.event_date);
    const baseLocation = ev.location_name || 'Kampus Universitas Majalengka';
    const locationText = ev.require_location
      ? `${baseLocation} (Wajib Presensi GPS di Lokasi)`
      : baseLocation;

    const text = `📢 *PENGUMUMAN KEGIATAN GENBI UNMA* 📢\n\n📌 *Acara*: ${ev.title}\n📂 *Kategori*: ${ev.category}\n🕒 *Waktu*: ${dateFormatted}\n📍 *Lokasi*: ${locationText}\n🎖️ *Bobot Poin*: +${ev.points} Poin Keaktifan\n\nMohon seluruh rekan-rekan penerima beasiswa Bank Indonesia hadir tepat waktu dan mengisi presensi via SIMAK GENBI:\n👉 ${window.location.origin}\n\n#GenBIUNMA #EnergiUntukNegeri #BankIndonesia`;

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };

  // Jalankan kamera scanner viewfinder real-time
  const startCameraScanner = async (facing: 'environment' | 'user' = cameraFacing) => {
    setIsCameraStarting(true);
    setCameraError(null);
    setScannerMessage(null);

    // Pastikan scanner sebelumnya dibersihkan
    await stopCameraScanner();

    // Berikan toleransi render DOM elemen #qr-reader
    const readerElement = document.getElementById('qr-reader');
    if (!readerElement) {
      setTimeout(() => startCameraScanner(facing), 120);
      return;
    }

    try {
      const html5QrCode = new Html5Qrcode('qr-reader');
      qrScannerRef.current = html5QrCode;

      const scanConfig = {
        fps: 15,
        qrbox: (viewWidth: number, viewHeight: number) => {
          const edge = Math.min(viewWidth, viewHeight);
          const size = Math.max(180, Math.floor(edge * 0.72));
          return { width: size, height: size };
        },
        aspectRatio: 1.0,
      };

      try {
        await html5QrCode.start(
          { facingMode: facing },
          scanConfig,
          (decodedText) => {
            if (isProcessingScanRef.current) return;
            isProcessingScanRef.current = true;
            stopCameraScanner();
            handleProcessAttendanceToken(decodedText);
          },
          () => {}
        );
        setIsCameraActive(true);
      } catch {
        // Fallback: telusuri device kamera yang ada
        const cameras = await Html5Qrcode.getCameras();
        if (cameras && cameras.length > 0) {
          const chosenCam =
            facing === 'environment'
              ? cameras.find(
                  (c) =>
                    c.label.toLowerCase().includes('back') ||
                    c.label.toLowerCase().includes('belakang') ||
                    c.label.toLowerCase().includes('environment')
                ) || cameras[0]
              : cameras.find(
                  (c) =>
                    c.label.toLowerCase().includes('front') ||
                    c.label.toLowerCase().includes('depan') ||
                    c.label.toLowerCase().includes('user')
                ) || cameras[cameras.length - 1];

          await html5QrCode.start(
            chosenCam.id,
            scanConfig,
            (decodedText) => {
              if (isProcessingScanRef.current) return;
              isProcessingScanRef.current = true;
              stopCameraScanner();
              handleProcessAttendanceToken(decodedText);
            },
            () => {}
          );
          setIsCameraActive(true);
        } else {
          throw new Error('Tidak ada kamera yang dapat diakses oleh browser.');
        }
      }
    } catch (camErr: any) {
      console.warn('Camera scanner exception:', camErr);
      const msg = camErr?.message || '';
      if (msg.includes('NotAllowedError') || msg.includes('Permission')) {
        setCameraError('Izin kamera ditolak oleh browser. Buka pengaturan browser smartphone Anda dan izinkan akses kamera untuk situs ini.');
      } else if (!window.isSecureContext && location.hostname !== 'localhost') {
        setCameraError(
          'Browser smartphone membatasi streaming kamera karena tidak menggunakan HTTPS. Buka aplikasi via URL HTTPS (contoh: https://...) atau ambil foto barcode di bawah.'
        );
      } else {
        setCameraError(msg || 'Gagal memulai streaming kamera scanner. Silakan coba lagi atau gunakan tombol foto di bawah.');
      }
    } finally {
      setIsCameraStarting(false);
    }
  };

  // Kamera Scanner lifecycle
  useEffect(() => {
    if (showScanModal && scanMode === 'camera') {
      const timer = setTimeout(() => {
        startCameraScanner(cameraFacing);
      }, 150);

      return () => {
        clearTimeout(timer);
        stopCameraScanner();
      };
    } else {
      stopCameraScanner();
    }
  }, [showScanModal, scanMode, cameraFacing]);

  // Fungsi Hitung Jarak Geografis (Haversine Formula dalam Meter)
  const calculateDistanceMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3; // Radius bumi dalam meter
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  };

  const handleDownloadCardPng = async () => {
    const { front, back } = memberCardRefs.current;
    if (!front || !back || isDownloadingCard) return;
    setIsDownloadingCard(true);
    try {
      const options = { scale: 3, useCORS: true, backgroundColor: null, logging: false };
      const frontCanvas = await html2canvas(front, options);
      const backCanvas = await html2canvas(back, options);
      const canvas = document.createElement('canvas');
      const gap = 36;
      canvas.width = frontCanvas.width + gap + backCanvas.width;
      canvas.height = Math.max(frontCanvas.height, backCanvas.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas tidak tersedia.');
      context.drawImage(frontCanvas, 0, 0);
      context.drawImage(backCanvas, frontCanvas.width + gap, 0);

      const image = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = image;
      link.download = `SmartID_SIMAK_GENBI_${profile.npm || profile.nim}_Depan-Belakang.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('Bagian depan dan belakang ID Card berhasil diunduh.', 'success');
    } catch {
      showToast('ID Card gagal diunduh. Coba lagi.', 'error');
    } finally {
      setIsDownloadingCard(false);
    }
  };

  // Validasi presensi dengan qr_token asli + Geofencing GPS Kampus UNMA & Rate Limiting Anti-Tebak Token
  const handleProcessAttendanceToken = async (token: string) => {
    const cleanToken = token.trim();
    if (!cleanToken) {
      setScannerMessage({ type: 'error', text: 'Kode token wajib diisi.' });
      return;
    }

    // Proteksi Rate Limiting: 3x salah tebak token -> kunci 20 detik
    const tokenRateKey = 'token_guess_' + (user.id || 'guest');
    const rateCheck = checkRateLimit(tokenRateKey, 3, 20);
    if (rateCheck.isLocked) {
      setScannerMessage({
        type: 'error',
        text: `Terlalu banyak percobaan kode token yang salah. Akses presensi dibatasi sementara selama ${rateCheck.retryAfterSeconds} detik.`,
      });
      return;
    }

    setIsSubmittingAttendance(true);
    setScannerMessage(null);

    try {
      if (serverAttendanceEnabled) {
        let result;
        try {
          result = await submitServerAttendance(user.id, cleanToken);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'Lokasi presensi tidak valid.') throw error;
          if (!navigator.geolocation) throw new Error('Perangkat tidak mendukung akses lokasi.');
          const position = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
              resolve,
              () => reject(new Error('Izinkan akses lokasi untuk mencatat presensi.')),
              { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 },
            );
          });
          result = await submitServerAttendance(user.id, cleanToken, position.coords.latitude, position.coords.longitude);
        }
        resetRateLimit(tokenRateKey);
        setShowScanModal(false);
        void stopCameraScanner().catch(() => {});
        showToast(result.alreadyRecorded ? 'Kehadiran sudah tercatat.' : 'Kehadiran dikonfirmasi server.',
          result.alreadyRecorded ? 'info' : 'success');
        void fetchAttendances();
        return true;
      }
      const matchedEvent = events.find(
        (e) => e.qr_token.toUpperCase() === cleanToken.toUpperCase()
      );

      if (!matchedEvent) {
        const failCheck = recordFailedAttempt(tokenRateKey, 3, 20);
        if (failCheck.isLocked) {
          setScannerMessage({
            type: 'error',
            text: `Kode token salah (3x). Akses presensi dikunci sementara selama ${failCheck.retryAfterSeconds} detik.`,
          });
        } else {
          setScannerMessage({
            type: 'error',
            text: `Kode token "${cleanToken}" tidak valid atau sesi kegiatan sudah dikunci. (Tersisa ${failCheck.remainingAttempts} percobaan)`,
          });
        }
        setIsSubmittingAttendance(false);
        return;
      }

      // Berhasil menemukan event yang valid -> Reset limiter tebak token
      resetRateLimit(tokenRateKey);

      // Cek apakah user sudah pernah presensi untuk agenda ini
      const isAlreadyAttended = attendances.some(
        (a) => a.event_id === matchedEvent.id && (a.status === 'hadir' || a.status === 'delegasi')
      ) || isEventAttendedByUser(matchedEvent.id, user.id, profile.npm || user.npm);

      if (isAlreadyAttended) {
        await stopCameraScanner();
        setShowScanModal(false);
        showToast(`Anda sudah tercatat hadir pada agenda "${matchedEvent.title}".`, 'info');
        isProcessingScanRef.current = false;
        setIsSubmittingAttendance(false);
        return true;
      }

      let userLat: number | null = null;
      let userLng: number | null = null;
      let locationNote = '';

      // User wajib aktifkan GPS saat presensi untuk mencatat koordinat lokasi nyata
      if (navigator.geolocation) {
        try {
          const position = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 6000,
              maximumAge: 0,
            });
          });
          userLat = position.coords.latitude;
          userLng = position.coords.longitude;
          locationNote = ` (Koordinat: ${userLat.toFixed(4)}, ${userLng.toFixed(4)})`;

          // Jika acara memiliki target lokasi & radius khusus yang ditentukan oleh BPH
          if (
            matchedEvent.require_location &&
            matchedEvent.target_lat &&
            matchedEvent.target_lng
          ) {
            const maxRadius = matchedEvent.radius_meters ?? 250;
            const distance = calculateDistanceMeters(
              userLat,
              userLng,
              matchedEvent.target_lat,
              matchedEvent.target_lng
            );

            if (distance > maxRadius) {
              throw new Error(
                `Presensi ditolak: Anda berada di luar radius lokasi pelaksanaan acara (${distance}m dari titik acara, batas toleransi: ${maxRadius}m).`
              );
            }
          }
        } catch (geoErr: any) {
          if (matchedEvent.require_location) {
            throw new Error(
              geoErr?.message ||
                'Wajib mengaktifkan GPS pada perangkat Anda untuk presensi acara ini.'
            );
          }
        }
      } else if (matchedEvent.require_location) {
        throw new Error('Perangkat Anda tidak mendukung fitur lokasi GPS.');
      }

      // Catat presensi secara terpadu ke seluruh subsistem & broadcast (Sinkron 100%)
      await recordUnifiedAttendance({
        eventId: matchedEvent.id,
        userId: user.id,
        userFullName: profile.fullName || user.fullName,
        userNpm: profile.npm || user.npm || user.nim || '-',
        userDivision: profile.division || user.division,
        userRole: (profile.role as Role) || user.role,
        eventTitle: matchedEvent.title,
        eventPoints: matchedEvent.points,
        eventCategory: matchedEvent.category,
        eventDate: matchedEvent.event_date,
        agendaCount: events.length,
        status: 'hadir',
        verified: true,
        userLat,
        userLng,
      });

      if (!navigator.onLine) {
        enqueueOfflineAttendance({
          userId: user.id,
          token: cleanToken,
          userLat,
          userLng,
          eventTitle: matchedEvent.title,
        });
        showToast('Presensi offline tersimpan di antrean perangkat.', 'info');
      }

      // Re-fetch data segar dari seluruh cache terpadu & database
      fetchLeaderboard();
      fetchEvaluation();
      fetchAttendances();

      // Poin keaktifan unlimited (standar BPH)
      const newTotalPoints = Math.max(0, evaluation.total_points + matchedEvent.points);
      const newPredicate: EvaluationPredicate = computeEvaluationPredicate(
        newTotalPoints,
        Math.min(100, Math.round(((evaluation.total_hadir + 1) / Math.max(1, events.length)) * 100))
      );

      // 5. Hentikan kamera dan tutup modal scanner
      await stopCameraScanner();
      setShowScanModal(false);

      // 6. Haptic Vibration & Audio Feedback
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([100, 50, 100]);
      }
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const playNote = (freq: number, start: number, duration: number) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
            gain.gain.setValueAtTime(0.12, ctx.currentTime + start);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + start);
            osc.stop(ctx.currentTime + start + duration);
          };
          playNote(523.25, 0, 0.14); // C5
          playNote(659.25, 0.1, 0.14); // E5
          playNote(783.99, 0.2, 0.22); // G5
          playNote(1046.5, 0.32, 0.35); // C6
        }
      } catch {}

      // 7. Tampilkan Pop-Up Notifikasi Berhasil Presensi yang Megah
      setAttendanceSuccessData({
        eventTitle: matchedEvent.title,
        category: matchedEvent.category,
        pointsAdded: matchedEvent.points,
        totalPoints: newTotalPoints,
        predicate: newPredicate,
        scannedAt: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB',
        locationNote: locationNote ? `Kampus UNMA ${locationNote}` : 'Terverifikasi Lokasi Kampus UNMA',
      });
      setShowSuccessModal(true);
      showToast(`Presensi berhasil: ${matchedEvent.title} (+${matchedEvent.points} Poin)!`, 'success');
      return navigator.onLine;
    } catch (err: any) {
      if (serverAttendanceEnabled && err.message === 'Token presensi tidak valid.') {
        recordFailedAttempt(tokenRateKey, 3, 20);
      }
      setScannerMessage({
        type: 'error',
        text: err.message || 'Gagal memproses presensi.',
      });
    } finally {
      setIsSubmittingAttendance(false);
      // Jika terjadi error atau validasi gagal, izinkan pengguna untuk mencoba scan kembali
      if (!showSuccessModal) {
        isProcessingScanRef.current = false;
      }
    }
  };

  const syncQueuedAttendance = async (item: { token: string; userLat?: number | null; userLng?: number | null }) => {
    if (!serverAttendanceEnabled) return (await handleProcessAttendanceToken(item.token)) === true;
    await submitServerAttendance(user.id, item.token, item.userLat, item.userLng);
    await fetchAttendances();
    return true;
  };

  // Submit Ajukan Izin dengan Integrasi Google Drive (Mesin SIAPOS) & Supabase
  const handleAjukanIzin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId) {
      showToast('Pilih agenda kegiatan yang ingin diajukan izin.', 'warning');
      return;
    }
    if (!keteranganIzin.trim() || keteranganIzin.trim().length < 5) {
      showToast('Keterangan alasan izin wajib diisi secara jelas (minimal 5 karakter).', 'warning');
      return;
    }
    if (!proofFile && !proofUrl.trim()) {
      showToast('Wajib melampirkan foto surat dokter, surat dispensasi, atau bukti pendukung lainnya.', 'warning');
      return;
    }

    setIsUploadingProof(true);
    try {
      let finalProofUrl = proofUrl.trim();
      const currentEvent = events.find((ev) => ev.id === selectedEventId);
      const fullNote = keteranganIzin ? `${alasanIzin} (${keteranganIzin})` : alasanIzin;

      // Jika ada file bukti yang diunggah pengguna (Surat Sakit, Dispensasi, dll)
      if (proofFile) {
        showToast('Mengunggah berkas ke Google Drive...', 'info');
        const uploadResult = await uploadProofToGDrive(proofFile, {
          uploaderNpm: profile.npm || profile.nim,
          uploaderName: profile.fullName,
          eventTitle: currentEvent?.title || 'Agenda GenBI',
          reason: fullNote,
          category: 'izin',
        });

        finalProofUrl = uploadResult.fileUrl;
      }

      // Catat ke Database Supabase
      try {
        const { error } = await (supabase.from('attendances') as any).insert({
          event_id: selectedEventId,
          user_id: user.id,
          status: jenisIzin,
          proof_url: finalProofUrl || fullNote,
          verified: false,
        });

        if (error) {
          if (error.code === '23505' || error.message.includes('unique')) {
            showToast('Anda sudah pernah mengajukan presensi/izin untuk agenda ini.', 'warning');
            setIsUploadingProof(false);
            return;
          }
          console.warn('Supabase izin insert note:', error.message);
        }
      } catch (dbErr: any) {
        console.warn('Database note:', dbErr?.message);
      }

      // Simpan juga ke state dan cache lokal
      const newIzin: AttendanceRecord = {
        id: `${jenisIzin}-` + Date.now(),
        event_id: selectedEventId,
        status: jenisIzin,
        proof_url: finalProofUrl || fullNote,
        verified: false,
        scanned_at: new Date().toISOString(),
        event_title: currentEvent?.title || 'Agenda Kegiatan GenBI',
        event_points: 0,
        event_date: currentEvent?.event_date,
        event_category: currentEvent?.category,
      };

      setAttendances((prev) => {
        const next = [newIzin, ...prev];
        localStorage.setItem('simak_attendances_' + user.id, JSON.stringify(next));
        return next;
      });

      // Sinkronkan ke simak_all_attendances untuk dibaca instan oleh Admin
      try {
        const storedAllRaw = localStorage.getItem('simak_all_attendances');
        const storedAll = storedAllRaw ? JSON.parse(storedAllRaw) : [];
        storedAll.unshift({
          id: 'izin-' + Date.now(),
          event_id: selectedEventId,
          user_id: user.id,
          status: 'izin',
          proof_url: finalProofUrl || fullNote,
          verified: false,
          scanned_at: new Date().toISOString(),
          full_name: profile.fullName || user.fullName,
          npm: profile.npm || user.npm || user.nim || '-',
          nim: profile.npm || user.npm || user.nim || '-',
          division: profile.division || user.division,
        });
        localStorage.setItem('simak_all_attendances', JSON.stringify(storedAll));
      } catch {}

      setIzinSuccess(true);
      setProofFile(null);
      setProofUrl('');
      setKeteranganIzin('');
      showToast('Pengajuan izin berhasil tersimpan dan diteruskan ke Pengurus BPH.', 'success');
      fetchEvaluation();
      fetchAttendances();
    } catch (err: any) {
      showToast(err.message || 'Gagal mengirim pengajuan izin.', 'error');
    } finally {
      setIsUploadingProof(false);
    }
  };

  // Helper Ambil Lokasi GPS Nyata untuk Presensi Delegasi BI
  const handleFetchDelegasiGps = () => {
    if (!navigator.geolocation) {
      showToast('Perangkat Anda tidak mendukung fitur lokasi GPS.', 'warning');
      return;
    }
    setIsFetchingDelegasiGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDelegasiGps({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setIsFetchingDelegasiGps(false);
      },
      (err) => {
        setIsFetchingDelegasiGps(false);
        showToast('Gagal mengambil koordinat GPS: ' + err.message, 'error');
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  // Submit Presensi Tugas Delegasi Bank Indonesia (Wilayah 9 & 10 Ciayumajakuning)
  const handleAjukanDelegasi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delegasiTitle.trim() || delegasiTitle.trim().length < 4) {
      showToast('Harap isi nama kegiatan penugasan delegasi Bank Indonesia dengan jelas.', 'warning');
      return;
    }
    if (!delegasiNote.trim() || delegasiNote.trim().length < 5) {
      showToast('Harap berikan deskripsi tugas delegasi atau nomor surat tugas (minimal 5 karakter).', 'warning');
      return;
    }
    if (!delegasiFile && !delegasiFileUrl.trim()) {
      showToast('Wajib melampirkan foto selfie kegiatan di lokasi acara atau foto ID Card tanda pengenal delegasi.', 'warning');
      return;
    }

    setIsUploadingDelegasi(true);
    try {
      let finalPhotoUrl = delegasiFileUrl.trim();

      // Deteksi GPS
      let lat = delegasiGps?.lat || null;
      let lng = delegasiGps?.lng || null;
      if (!lat && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 6000, enableHighAccuracy: true });
          });
          lat = Number(pos.coords.latitude.toFixed(6));
          lng = Number(pos.coords.longitude.toFixed(6));
        } catch {}
      }

      // Upload ke Google Drive
      if (delegasiFile) {
        showToast('Mengunggah bukti foto delegasi ke Google Drive...', 'info');
        const uploadResult = await uploadProofToGDrive(delegasiFile, {
          uploaderNpm: profile.npm || profile.nim,
          uploaderName: profile.fullName,
          eventTitle: `[DELEGASI BI] ${delegasiTitle} (${delegasiCity})`,
          reason: delegasiNote,
          category: 'delegasi',
          lat,
          lng,
          city: delegasiCity,
          addWatermark: true,
        });
        finalPhotoUrl = uploadResult.fileUrl;
      }

      const targetEventId = 'e4444444-4444-4444-4444-444444444444';

      const delegasiMetadata = JSON.stringify({
        isDelegasi: true,
        title: delegasiTitle.trim(),
        city: delegasiCity,
        note: delegasiNote.trim(),
        photoUrl: finalPhotoUrl,
        lat,
        lng,
        submittedAt: new Date().toISOString(),
      });

      // Pastikan event sistem delegasi tersedia di Supabase agar insert tidak gagal FK
      try {
        await (supabase.from('events') as any).upsert(
          {
            id: targetEventId,
            title: 'Penugasan Delegasi Bank Indonesia (Wilayah 9 & 10 Ciayumajakuning)',
            category: 'mubes-system',
            event_date: new Date().toISOString(),
            points: getPointSettings().delegasiPoints,
            qr_token: 'DELEGASI-BI-SYSTEM',
            is_active: false,
            require_location: false,
          },
          { onConflict: 'id' }
        );
      } catch {}

      // Insert ke Database Supabase attendances
      let savedDelegasiId = 'delegasi-' + Date.now();
      try {
        const { data: insertedAtt, error } = await (supabase.from('attendances') as any)
          .insert({
            event_id: targetEventId,
            user_id: user.id,
            status: 'delegasi',
            proof_url: delegasiMetadata,
            verified: false,
            user_lat: lat,
            user_lng: lng,
          })
          .select('id')
          .maybeSingle();

        if (insertedAtt?.id) {
          savedDelegasiId = insertedAtt.id;
        }

        if (error) {
          if (error.code === '23505' || error.message.includes('unique')) {
            showToast('Anda sudah pernah mengajukan presensi delegasi pada agenda ini.', 'warning');
            setIsUploadingDelegasi(false);
            return;
          }
          console.warn('Supabase delegasi insert note:', error.message);
        }
      } catch (dbErr: any) {
        console.warn('Database note:', dbErr?.message);
      }

      const delegasiPointsValue = getPointSettings().delegasiPoints;

      // Simpan ke state dan cache lokal
      const newDelegasiItem: AttendanceRecord = {
        id: savedDelegasiId,
        event_id: targetEventId,
        status: 'delegasi',
        proof_url: delegasiMetadata,
        verified: false,
        scanned_at: new Date().toISOString(),
        event_title: `[DELEGASI BI] ${delegasiTitle} (${delegasiCity})`,
        event_points: delegasiPointsValue,
        event_date: new Date().toISOString(),
        event_category: 'Wajib',
      };

      setAttendances((prev) => {
        const next = [newDelegasiItem, ...prev];
        localStorage.setItem('simak_attendances_' + user.id, JSON.stringify(next));
        return next;
      });

      // Simpan ke simak_all_attendances untuk sinkronisasi seketika ke Admin
      try {
        const storedAllRaw = localStorage.getItem('simak_all_attendances');
        const storedAll = storedAllRaw ? JSON.parse(storedAllRaw) : [];
        storedAll.unshift({
          id: 'delegasi-' + Date.now(),
          event_id: targetEventId,
          user_id: user.id,
          status: 'delegasi',
          proof_url: delegasiMetadata,
          verified: false,
          scanned_at: new Date().toISOString(),
          full_name: profile.fullName || user.fullName,
          npm: profile.npm || user.npm || user.nim || '-',
          nim: profile.npm || user.npm || user.nim || '-',
          division: profile.division || user.division,
          user_lat: lat,
          user_lng: lng,
        });
        localStorage.setItem('simak_all_attendances', JSON.stringify(storedAll));
      } catch {}

      setDelegasiSuccess(true);
      setDelegasiFile(null);
      setDelegasiFileUrl('');
      setDelegasiTitle('');
      setDelegasiNote('');
      showToast(
        `Presensi tugas delegasi berhasil diajukan dan diteruskan ke BPH (+${delegasiPointsValue} Poin).`,
        'success'
      );
      fetchEvaluation();
      fetchAttendances();
    } catch (err: any) {
      showToast(err.message || 'Gagal mengirim presensi tugas delegasi.', 'error');
    } finally {
      setIsUploadingDelegasi(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-800 flex flex-col items-center relative overflow-x-hidden md:pb-0">
      {/* Floating Toast Notification (Hijau = Sukses, Merah = Gagal/Error, Kuning = Info/Peringatan) */}
      {toast && (
        <div
          className={`fixed top-5 z-50 px-4 py-2.5 rounded-2xl shadow-2xl backdrop-blur-md border flex items-center gap-2.5 text-xs font-bold animate-in slide-in-from-top-4 duration-300 ${
            toast.type === 'error'
              ? 'bg-rose-600/95 text-white border-rose-400/50 shadow-rose-950/40'
              : toast.type === 'info' || toast.type === 'warning'
              ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-amber-950/30 font-extrabold'
              : 'bg-emerald-600/95 text-white border-emerald-400/50 shadow-emerald-950/40'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-100 shrink-0" />
          ) : toast.type === 'info' || toast.type === 'warning' ? (
            <Info className="w-4 h-4 text-slate-950 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-100 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Switch Banner jika BPH sedang melihat tampilan anggota */}
      {onSwitchToAdminView && (
        <div className="w-full bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 text-white px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2 text-xs shadow-md border-b border-blue-600/40 sticky top-0 z-40">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
            <span className="font-semibold truncate">
              Mode Pratinjau Anggota (BPH) &bull; {profile.fullName}
            </span>
          </div>
          <button
            onClick={onSwitchToAdminView}
            className="px-2.5 sm:px-3 py-1 bg-white text-blue-900 rounded-lg font-bold text-[11px] hover:bg-blue-50 transition shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
          >
            Kembali ke BPH &rarr;
          </button>
        </div>
      )}

      {/* Main Container Responsif (Full-width Header & Footer, Max-7XL Content) */}
      <div className="w-full min-h-screen flex flex-col">
        {/* Sticky Header Glassmorphism PWA */}
        <header className="sticky top-0 z-30 w-full px-4 sm:px-8 py-3.5 bg-white/90 backdrop-blur-xl border-b border-slate-200/80 shadow-xs">
          <div className="w-full max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white p-1.5 shadow-md shadow-blue-600/10 ring-2 ring-blue-100 border border-slate-100 flex items-center justify-center">
              <img
                src="/logo-genbi.png"
                alt="Logo GenBI UNMA"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-base tracking-tight text-slate-900">SIMAK</span>
                <span className="font-extrabold text-base tracking-tight text-blue-600">
                  GENBI
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-bold tracking-wider uppercase leading-none">
                Komisariat UNMA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Tag Role & Divisi Header */}
            {profile.role === 'admin' ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black bg-blue-100 text-blue-900 border border-blue-200 shadow-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
                {resolveUserJabatan(profile)}
              </span>
            ) : profile.role === 'kadiv' ? (
              <span className="hidden sm:inline-flex items-center px-3 py-1 rounded-full text-[11px] font-black bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-xs">
                Kadiv {profile.division}
              </span>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200/80">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                {profile.division}
              </span>
            )}

            {/* Tombol Lonceng Notifikasi PWA */}
            <button
              onClick={handleTogglePushNotification}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                isPushEnabled
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border-slate-200'
              }`}
              title={isPushEnabled ? 'Notifikasi PWA Aktif (Klik untuk kirim tes)' : 'Aktifkan Pengingat Notifikasi Presensi'}
            >
              <Bell className={`w-3.5 h-3.5 ${isPushEnabled ? 'text-emerald-600' : 'text-slate-500'}`} />
              <span className="hidden sm:inline">{isPushEnabled ? 'Notifikasi Aktif' : 'Notifikasi'}</span>
            </button>

            {/* Tombol Pengaturan Profil */}
            <button
              onClick={() => setShowProfileModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 text-xs font-bold transition cursor-pointer"
              title="Pengaturan Profil Anggota"
            >
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.fullName}
                  className="w-4 h-4 rounded-full object-cover shrink-0"
                />
              ) : (
                <Settings className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span className="hidden sm:inline">Profil</span>
            </button>

            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 text-xs font-bold transition cursor-pointer"
              title="Keluar dari Akun"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
          </div>
        </header>

        {/* Content Body */}
        <main className="w-full max-w-7xl mx-auto flex-1 p-4 sm:p-6 lg:p-8 pb-10 space-y-6">
          {/* OFFLINE QUEUE FLOATING BANNER */}
          {offlineQueueCount > 0 && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-300/80 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md shadow-amber-500/10 animate-in fade-in duration-300">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center justify-center shrink-0 shadow-sm">
                  <Wifi className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-black text-amber-950 flex items-center gap-2">
                    <span>{offlineQueueCount} Formulir Presensi Tersimpan di HP (Antrean Offline)</span>
                  </h4>
                  <p className="text-[11px] text-amber-800 leading-tight mt-0.5">
                    Data Anda aman tersimpan di memori perangkat dan otomatis terkirim begitu HP Anda kembali terhubung internet.
                  </p>
                </div>
              </div>

              <button
                onClick={handleManualSyncQueue}
                disabled={isSyncingQueue}
                className="self-start sm:self-center px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 text-xs font-black transition cursor-pointer flex items-center gap-1.5 shadow-sm disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
                <span>{isSyncingQueue ? 'Mensinkronkan...' : 'Sinkronkan Sekarang'}</span>
              </button>
            </div>
          )}

          {/* Greeting Banner */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 px-1">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-tight">
                Halo, {profile.fullName}
              </h2>
              {profile.division === 'Belum Ada Divisi' && (
                <p className="mt-1 text-sm text-slate-600">Divisi belum ditetapkan oleh BPH.</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-white/90 border border-slate-200 shadow-xs text-slate-700">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                <span>{currentPeriod.name.startsWith('Semester') ? currentPeriod.name : `Semester ${currentPeriod.semester} ${currentPeriod.academicYear}`}</span>
              </span>
            </div>
          </div>

          {/* GRID LAYOUT: Desktop 12 Kolom (5 Kolom Kiri, 7 Kolom Kanan), Mobile Vertikal */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 md:gap-6 items-start">
            {/* ======================================================== */}
            {/* KOLOM KIRI (md:col-span-5): KARTU ANGGOTA & QUICK ACTIONS */}
            {/* ======================================================== */}
            <div className="md:col-span-5 space-y-4">
              {/* Header Tab Pilihan Sisi Kartu (Depan / Belakang) */}
              <div className="flex items-center justify-between px-1 gap-1.5 flex-nowrap">
                <div className="flex items-center gap-1 p-1 rounded-2xl bg-white/80 border border-slate-200/80 shadow-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => setCardSide('front')}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      cardSide === 'front'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tampak Depan
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardSide('back')}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      cardSide === 'back'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tampak Belakang
                  </button>
                </div>

                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCardSide(cardSide === 'front' ? 'back' : 'front')}
                    className="p-1.5 sm:p-2 rounded-xl bg-white/90 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 transition cursor-pointer shadow-xs"
                    title="Putar Sisi Kartu"
                  >
                    <RotateCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCardPng}
                    disabled={isDownloadingCard}
                    className="flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold text-[11px] sm:text-xs shadow-md shadow-blue-600/20 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    title="Unduh bagian depan dan belakang ID Card"
                    aria-label={isDownloadingCard ? 'Mengunduh ID Card' : 'Unduh bagian depan dan belakang ID Card'}
                  >
                    <Download className={`w-3.5 h-3.5 ${isDownloadingCard ? 'animate-bounce' : ''}`} />
                    <span className="hidden sm:inline">{isDownloadingCard ? 'Mengunduh...' : 'Unduh ID Card'}</span>
                  </button>
                </div>
              </div>

              {/* KARTU IDENTITAS VERTIKAL RESMI SIMAK GENBI (SMART ID CARD) */}
              <div className="relative">
              {(['front', 'back'] as const).map((side) => (
              <div
                key={side}
                ref={(element) => { memberCardRefs.current[side] = element; }}
                aria-hidden={side !== cardSide}
                inert={side !== cardSide}
                className={`${side === cardSide ? 'relative' : 'absolute top-0 right-[200vw] pointer-events-none'} max-w-[330px] w-full mx-auto rounded-[32px] overflow-hidden select-none transition-all duration-300 shadow-2xl shadow-blue-950/40 border border-white/20`}
                style={{
                  aspectRatio: '1 / 1.58',
                  background: 'linear-gradient(155deg, #061127 0%, #0d2556 42%, #143575 75%, #081736 100%)',
                }}
              >
                {/* Visual Glass Sheen & Holographic Mesh Lighting */}
                <div className="absolute inset-0 bg-gradient-to-tr from-white/10 via-transparent to-white/5 pointer-events-none" />
                <div className="absolute -top-24 -right-24 w-60 h-60 rounded-full bg-blue-500/25 blur-2xl pointer-events-none" />
                <div className="absolute -bottom-24 -left-24 w-60 h-60 rounded-full bg-indigo-500/25 blur-2xl pointer-events-none" />
                
                {/* Geometric Security Concentric Rings (Ciri Khas Cetak Pengaman Uang / Kartu Bank Indonesia) */}
                <div className="absolute -right-16 top-28 w-64 h-64 rounded-full border border-white/5 pointer-events-none" />
                <div className="absolute -right-28 top-16 w-88 h-88 rounded-full border border-white/5 pointer-events-none" />
                <div className="absolute -left-20 bottom-16 w-56 h-56 rounded-full border border-white/5 pointer-events-none" />

                {/* 1. Lubang Tali Lanyard / Smart ID Slot */}
                <div className="pt-3 pb-1 flex justify-center relative z-10">
                  <div className="w-12 h-2 rounded-full bg-white/20 border border-white/30 shadow-inner" />
                </div>

                {side === 'front' ? (
                  /* ================= TAMPAK DEPAN (SMART ID VERTIKAL RESMI SIMAK GENBI) ================= */
                  <div className="h-[calc(100%-20px)] flex flex-col justify-between relative px-5 pt-1 pb-4 text-white">
                    {/* Header: Logo Resmi & Brand SIMAK GENBI */}
                    <div className="relative z-10 flex items-center justify-between pb-2.5 border-b border-white/15">
                      <div className="flex items-center gap-2">
                        <div className="w-9 h-9 rounded-xl bg-white p-1.5 shadow-md border border-white/50 flex items-center justify-center shrink-0">
                          <img
                            src="/logo-genbi.png"
                            alt="Logo GenBI"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-extrabold tracking-tight text-white">SIMAK</span>
                            <span className="text-xs font-extrabold tracking-tight text-blue-300">GENBI</span>
                          </div>
                          <p className="text-[9px] font-bold text-blue-200/90 tracking-wider uppercase leading-none mt-0.5">
                            KOMISARIAT UNMA
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Center: Foto Avatar & Identitas Lengkap Anggota */}
                    <div className="relative z-10 text-center my-auto py-1">
                      {/* Avatar Profile Ring */}
                      <div
                        onClick={() => avatarFileInputRef.current?.click()}
                        className="group relative w-19 h-19 mx-auto mb-2 cursor-pointer"
                        title="Klik untuk memasang / mengganti foto profil ID Card"
                      >
                        <div className="w-full h-full rounded-full p-0.5 bg-gradient-to-tr from-amber-400 via-blue-400 to-indigo-400 shadow-xl shadow-blue-900/50 relative overflow-hidden">
                          <div className="w-full h-full rounded-full bg-slate-900 border-2 border-white flex items-center justify-center text-white font-black text-2xl uppercase overflow-hidden">
                            {profile.avatarUrl ? (
                              <img
                                src={profile.avatarUrl}
                                alt={profile.fullName}
                                className="w-full h-full object-cover"
                                crossOrigin="anonymous"
                              />
                            ) : (
                              profile.fullName.charAt(0)
                            )}
                          </div>

                          {/* Hover Overlay Kamera */}
                          <div className="absolute inset-0 bg-slate-950/60 rounded-full flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-white text-[9px] font-bold">
                            <Camera className="w-4 h-4 text-white mb-0.5" />
                            <span>{profile.avatarUrl ? 'Ganti' : 'Pasang'}</span>
                          </div>
                        </div>

                        <span className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-emerald-500 border-2 border-slate-900 flex items-center justify-center shadow-xs">
                          {profile.avatarUrl ? (
                            <CheckCircle2 className="w-3 h-3 text-white" />
                          ) : (
                            <Camera className="w-2.5 h-2.5 text-white" />
                          )}
                        </span>
                      </div>

                      {/* Nama Lengkap */}
                      <h3 className="text-sm sm:text-base font-black text-white tracking-wide uppercase px-2 line-clamp-1 leading-snug drop-shadow-sm">
                        {profile.fullName}
                      </h3>

                      {/* NPM Capsule */}
                      <div className="mt-1">
                        <span className="font-mono text-xs font-bold text-blue-200 bg-black/40 backdrop-blur-md px-3 py-0.5 rounded-full border border-white/15 tracking-wider inline-block">
                          NPM {profile.npm || profile.nim}
                        </span>
                      </div>

                      {/* Divisi & Jabatan Badge */}
                      <p className="text-[11px] text-blue-100 font-medium mt-1">
                        {profile.division}
                      </p>

                      <div className="mt-1.5 flex justify-center">
                        {(() => {
                          if (profile.role === 'kadiv') {
                            return (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black text-[9px] uppercase tracking-wider shadow-sm">
                                Kepala Divisi
                              </span>
                            );
                          }
                          if (profile.role === 'admin') {
                            return (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-blue-500 text-white font-black text-[9px] uppercase tracking-wider shadow-sm border border-blue-400/40">
                                <ShieldCheck className="w-2.5 h-2.5 text-white" />
                                {resolveUserJabatan(profile)}
                              </span>
                            );
                          }
                          return (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white/15 text-blue-100 font-bold text-[9px] uppercase tracking-wider border border-white/20">
                              Anggota
                            </span>
                          );
                        })()}
                      </div>

                      {/* QR Code Presensi Resmi dalam Card Tile Putih */}
                      <div className="mt-2.5 inline-block p-2 bg-white rounded-2xl shadow-xl shadow-black/30 border-2 border-blue-400/30">
                        <QRCodeSVG
                          value={`GENBI-MEMBER:${profile.id}:${profile.npm || profile.nim}:${profile.division}`}
                          size={110}
                          level="H"
                          includeMargin={false}
                        />
                      </div>
                      <span className="text-[8px] font-mono font-bold text-blue-300/80 block uppercase tracking-widest mt-1">
                        ID PRESENSI DIGITAL RESMI
                      </span>
                    </div>

                    {/* Footer Kartu Institusional Presisi (Tanpa Alamat Website) */}
                    <div className="relative z-10 pt-2.5 border-t border-white/15 text-center space-y-0.5">
                      <p className="text-[9px] font-bold text-blue-200 tracking-wider uppercase">
                        BANK INDONESIA &bull; ENERGI UNTUK NEGERI
                      </p>
                      <p className="text-[8px] text-blue-300/70 font-medium uppercase tracking-widest">
                        GENBI KOMISARIAT UNIVERSITAS MAJALENGKA
                      </p>
                    </div>
                  </div>
                ) : (
                  /* ================= TAMPAK BELAKANG (SMART ID VERTIKAL RESMI SIMAK GENBI) ================= */
                  <div className="h-[calc(100%-20px)] flex flex-col justify-between relative px-5 pt-3 pb-4 text-white text-center">
                    {/* Header Belakang */}
                    <div className="relative z-10 border-b border-white/15 pb-2">
                      <h4 className="text-[11px] font-black tracking-widest text-white uppercase">
                        KARTU TANDA PENERIMA BEASISWA
                      </h4>
                      <p className="text-[9px] text-blue-200/80 font-medium uppercase mt-0.5">
                        Komisariat Universitas Majalengka
                      </p>
                    </div>

                    {/* Logo Besar & Nilai Filosofis GenBI */}
                    <div className="relative z-10 my-auto py-2 space-y-3">
                      <div className="w-20 h-20 rounded-3xl bg-white p-2.5 mx-auto shadow-2xl border border-white/40 flex items-center justify-center">
                        <img
                          src="/logo-genbi.png"
                          alt="Logo GenBI"
                          className="w-full h-full object-contain"
                        />
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-xs font-black tracking-widest uppercase text-white">
                          GENERASI BARU INDONESIA
                        </h3>
                        <p className="text-[10px] text-amber-300 font-bold tracking-wide">
                          Frontrunners &bull; Change Agents &bull; Future Leaders
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-white/5 border border-white/10 text-[9px] text-blue-100/90 leading-relaxed max-w-[270px] mx-auto text-center font-medium">
                        Kartu ini merupakan tanda pengenal digital resmi penerima Beasiswa Bank Indonesia di Universitas Majalengka. Berlaku selama periode kepengurusan aktif.
                      </div>
                    </div>

                    {/* Footer Belakang Presisi (Tanpa Alamat Website) */}
                    <div className="relative z-10 pt-2.5 border-t border-white/15 text-center space-y-0.5">
                      <p className="text-[9px] font-bold text-blue-200 tracking-wider uppercase">
                        BANK INDONESIA &bull; ENERGI UNTUK NEGERI
                      </p>
                      <p className="text-[8px] text-blue-300/70 font-medium uppercase tracking-widest">
                        SIMAK GENBI &bull; SISTEM MANAJEMEN &amp; KEAKTIFAN
                      </p>
                    </div>
                  </div>
                )}
              </div>

              ))}
              </div>

              {/* Quick Actions (Presensi QR, Tugas Delegasi BI Wilayah 9 & 10, Ajukan Izin) */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <button
                  onClick={() => {
                    isProcessingScanRef.current = false;
                    setShowScanModal(true);
                    setScannerMessage(null);
                  }}
                  className="hidden items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-slate-800 shadow-sm transition-colors active:scale-[0.98] sm:flex"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition shadow-xs shrink-0">
                    <ScanLine className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <span className="block text-xs font-black text-slate-900">Presensi QR</span>
                    <span className="block text-[10px] text-slate-500 font-medium">Scan kegiatan UNMA</span>
                  </div>
                </button>

                {/* Tombol Presensi Delegasi Bank Indonesia */}
                <button
                  onClick={() => {
                    setShowDelegasiModal(true);
                    setDelegasiSuccess(false);
                  }}
                  className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/95 backdrop-blur-xl border border-amber-200/90 ring-1 ring-amber-400/20 shadow-md shadow-amber-500/10 hover:border-amber-400 hover:shadow-lg hover:shadow-amber-500/15 text-slate-800 transition-all duration-200 group cursor-pointer active:scale-[0.98]"
                >
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-100 to-yellow-100 text-amber-700 flex items-center justify-center group-hover:bg-gradient-to-tr group-hover:from-amber-500 group-hover:to-yellow-400 group-hover:text-slate-950 transition shadow-xs shrink-0 font-black">
                    <Award className="w-5 h-5 text-amber-600 group-hover:text-slate-950 transition" />
                  </div>
                  <div className="text-left flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="block text-xs font-black leading-tight text-slate-900">Tugas Delegasi</span>
                      <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-950 text-[9px] font-black shadow-xs shrink-0 tracking-tight">
                        +{pointSettings.delegasiPoints} P
                      </span>
                    </div>
                    <span className="block text-[10px] text-amber-800 font-bold truncate">Perwakilan BI</span>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setShowIzinModal(true);
                    setIzinSuccess(false);
                    if (events.length > 0 && !selectedEventId) {
                      setSelectedEventId(events[0].id);
                    }
                  }}
                  className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/90 backdrop-blur-xl border border-white ring-1 ring-slate-900/5 shadow-md shadow-slate-200/50 hover:border-indigo-500 hover:shadow-lg hover:shadow-indigo-500/10 text-slate-800 transition-all duration-200 group cursor-pointer active:scale-[0.98]"
                >
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white transition shadow-xs shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <span className="block text-xs font-black text-slate-900">Ajukan Izin</span>
                    <span className="block text-[10px] text-slate-500 font-medium">Dispensasi resmi</span>
                  </div>
                </button>
              </div>
            </div>

            {/* ======================================================== */}
            {/* KOLOM KANAN (md:col-span-7): EVALUASI, AGENDA, & RIWAYAT */}
            {/* ======================================================== */}
            <div className="md:col-span-7 space-y-5">
              {/* Kartu Evaluasi Keaktifan (Glassmorphism + Dynamic Progress) */}
              <div className="p-5 sm:p-6 rounded-[28px] bg-white/90 backdrop-blur-xl border border-white ring-1 ring-slate-900/5 shadow-xl shadow-slate-200/50 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2.5 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200/80 shadow-xs shrink-0">
                      <Award className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight leading-snug">
                        Evaluasi Keaktifan Anggota
                      </h3>
                    </div>
                  </div>
                </div>

                {/* Status Evaluasi & Tingkat Kehadiran (Angka poin bersifat internal BPH) */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Status:
                    </span>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-black border ${
                        evaluation.predicate === 'Sangat Aktif'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : evaluation.predicate === 'Aktif'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {evaluation.predicate === 'Anggota Baru' ? 'Belum dinilai' : evaluation.predicate}
                    </span>
                  </div>
                  <span className="text-xs font-extrabold text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-100">
                    {evaluation.predicate === 'Anggota Baru' ? 'Kehadiran belum dinilai' : `${evaluation.attendance_percentage}% Tingkat Kehadiran`}
                  </span>
                </div>

                {/* Metric counters */}
                <div className="grid grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 text-center">
                  <div className="p-3 rounded-2xl bg-slate-50/80 border border-slate-100 transition hover:bg-slate-100/60">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Hadir Kegiatan
                    </span>
                    <span className="block text-lg font-black text-slate-900 mt-0.5">
                      {evaluation.total_hadir} <span className="text-xs font-medium text-slate-400">kali</span>
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50/80 border border-slate-100 transition hover:bg-slate-100/60">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Izin Resmi
                    </span>
                    <span className="block text-lg font-black text-slate-900 mt-0.5">
                      {evaluation.total_izin} <span className="text-xs font-medium text-slate-400">kali</span>
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50/80 border border-slate-100 transition hover:bg-slate-100/60">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Alfa / Absen
                    </span>
                    <span className="block text-lg font-black text-emerald-600 mt-0.5">
                      {evaluation.total_alfa}
                    </span>
                  </div>
                </div>

              </div>

              {/* Navigation Tabs (Agenda vs Riwayat vs Panduan Poin) */}
              <div className="space-y-3">
                {/* Banner Notifikasi Pengumuman Resmi Mubes jika sudah diterbitkan */}
                {awardsState.isPublished && (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 text-slate-950 shadow-md shadow-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-in slide-in-from-top-2 duration-300">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-white/90 p-1.5 flex items-center justify-center shrink-0 shadow-xs">
                        <Trophy className="w-4 h-4 text-amber-600" />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold tracking-tight">
                          Hasil Resmi Reward Mubes Telah Terbit
                        </h4>
                        <p className="text-[11px] font-medium text-slate-900">
                          BPH telah mempublikasikan 8 penerima penghargaan tahunan GenBI UNMA.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('mubes-awards');
                        fetchMubesAwardsCloud();
                      }}
                      className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-900 text-white text-xs font-black shadow-xs transition cursor-pointer shrink-0"
                    >
                      Buka Hall of Fame &rarr;
                    </button>
                  </div>
                )}

                <div className="hidden p-1 bg-white/90 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-xs gap-1 md:flex">
                  <button
                    onClick={() => {
                      setActiveTab('events');
                      setAgendaPage(1);
                    }}
                    className={`flex-1 min-w-[90px] py-2 rounded-xl text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
                      activeTab === 'events'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Agenda ({events.length})</span>
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('history');
                      setHistoryPage(1);
                    }}
                    className={`flex-1 min-w-[90px] py-2 rounded-xl text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
                      activeTab === 'history'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Riwayat ({attendances.length})</span>
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('leaderboard');
                      fetchLeaderboard();
                    }}
                    className={`flex-1 min-w-[105px] py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition cursor-pointer ${
                      activeTab === 'leaderboard'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Leaderboard</span>
                    {profile.role === 'member' && !leaderboardPublish.isPublished && (
                      <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('mubes-awards');
                      fetchMubesAwardsCloud();
                    }}
                    className={`flex-1 min-w-[115px] py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition cursor-pointer relative ${
                      activeTab === 'mubes-awards'
                        ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-md shadow-amber-500/20'
                        : 'text-amber-800 bg-amber-50 hover:bg-amber-100'
                    }`}
                  >
                    <span>Reward Mubes</span>
                    {(awardsState.isPublished || awardsState.isVotingOpen) && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 ml-0.5" />
                    )}
                  </button>

                  <button
                    onClick={() => setActiveTab('tiers')}
                    className={`flex-1 min-w-[85px] py-2 rounded-xl text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
                      activeTab === 'tiers'
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Panduan</span>
                  </button>
                </div>

                {/* TAB 1: AGENDA & SESI TERBUKA */}
                {activeTab === 'events' && (
                  <div className="space-y-3">
                    {events.length === 0 ? (
                      <div className="p-8 rounded-[28px] bg-white/80 backdrop-blur-md border border-dashed border-slate-200 text-center space-y-2.5">
                        <CalendarDays className="w-10 h-10 text-slate-300 mx-auto" />
                        <h4 className="text-sm font-bold text-slate-700">
                          Belum ada agenda atau proker terjadwal
                        </h4>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                          Pengurus belum membuka sesi presensi baru. Jadwal kegiatan akan muncul otomatis saat sesi dibuka.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {paginatedEvents.map((agenda) => {
                          const badgeColor =
                            agenda.category === 'Wajib'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : agenda.category === 'Proker'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200';

                          const formattedDateWIB = formatDateTimeWIB(agenda.event_date);

                          const matchedAttendance = attendances.find((a) => {
                            if (a.event_id === agenda.id) return true;
                            if (a.event_id === 'del-bnsp-2026' && agenda.id === 'evt-del-bnsp-2026') return true;
                            if (a.event_id === 'del-hiv-2026' && agenda.id === 'evt-del-hiv-2026') return true;
                            if (a.event_id === 'del-tot-2026' && agenda.id === 'evt-del-tot-2026') return true;
                            const aTitle = String(a.event_title || '').trim().toLowerCase();
                            const evTitle = String(agenda.title || '').trim().toLowerCase();
                            if (!aTitle || !evTitle) return false;
                            return aTitle === evTitle || evTitle.includes(aTitle) || aTitle.includes(evTitle);
                          });
                          const isAlreadyAttended = matchedAttendance?.status === 'hadir' || matchedAttendance?.status === 'delegasi';
                          const isAlreadyIzin = matchedAttendance?.status === 'izin' || matchedAttendance?.status === 'sakit';

                          return (
                            <div
                              key={agenda.id}
                              className={`space-y-3 rounded-2xl border bg-white p-4 shadow-sm transition-colors ${
                                isAlreadyAttended
                                  ? 'border-emerald-300 bg-emerald-50/30'
                                  : isAlreadyIzin
                                  ? 'border-blue-300 bg-blue-50/20'
                                  : 'border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badgeColor}`}>
                                    {agenda.category}
                                  </span>
                                  <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    +{agenda.points} Poin
                                  </span>
                                </div>

                                {isAlreadyAttended ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black border border-emerald-300">
                                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Sudah Hadir</span>
                                  </span>
                                ) : isAlreadyIzin ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-[11px] font-bold border border-blue-300">
                                    <Hourglass className="w-3.5 h-3.5 text-blue-600" />
                                    <span>
                                      {matchedAttendance.status === 'sakit'
                                        ? matchedAttendance.verified
                                          ? 'Sakit Disetujui'
                                          : 'Sakit Diajukan'
                                        : matchedAttendance.verified
                                        ? 'Izin Disetujui'
                                        : 'Izin Diajukan'}
                                    </span>
                                  </span>
                                ) : agenda.is_active === false ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold border border-slate-200">
                                    <span>Sesi Ditutup</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      isProcessingScanRef.current = false;
                                      setManualToken('');
                                      setShowScanModal(true);
                                      setScanMode('manual');
                                    }}
                                    className="text-[11px] font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition"
                                  >
                                     <span>Masukkan token</span>
                                  </button>
                                )}
                              </div>

                              <h4 className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900 sm:text-base">
                                {agenda.title}
                              </h4>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-500 pt-1">
                                <div className="flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{formattedDateWIB}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{agenda.location_name || 'Kampus Universitas Majalengka'}</span>
                                </div>
                              </div>
                              <div className="pt-2 border-t border-slate-100 flex justify-end text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handleShareWhatsApp(agenda)}
                                  className="flex min-h-10 items-center gap-1 rounded-xl px-2.5 py-1 font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                  Bagikan agenda
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {totalAgendaPages > 1 && (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/80">
                        <button
                          type="button"
                          onClick={() => setAgendaPage((p) => Math.max(1, p - 1))}
                          disabled={safeAgendaPage <= 1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Sebelumnya
                        </button>
                        <span className="text-[11px] font-bold text-slate-500">
                          Halaman {safeAgendaPage} dari {totalAgendaPages}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAgendaPage((p) => Math.min(totalAgendaPages, p + 1))}
                          disabled={safeAgendaPage >= totalAgendaPages}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Berikutnya
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: RIWAYAT KEHADIRAN ANGGOTA */}
                {activeTab === 'history' && (
                  <div className="space-y-3">
                    {attendances.length === 0 ? (
                      <div className="p-8 rounded-[28px] bg-white/80 backdrop-blur-md border border-dashed border-slate-200 text-center space-y-2">
                        <CalendarX className="w-10 h-10 text-slate-300 mx-auto" />
                        <h4 className="text-sm font-bold text-slate-700">
                          Belum ada riwayat presensi tercatat
                        </h4>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                          Gunakan tombol Presensi QR saat kegiatan berlangsung atau ajukan dispensasi resmi jika berhalangan.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {paginatedAttendances.map((att) => {
                          const isHadir = att.status === 'hadir';
                          const isIzin = att.status === 'izin';
                          const isSakit = att.status === 'sakit';
                          const isDelegasi = att.status === 'delegasi';

                          let displayNote = att.proof_url || '';
                          if (displayNote && displayNote.startsWith('{')) {
                            try {
                              const parsedMeta = JSON.parse(displayNote);
                              if (parsedMeta?.isDelegasi) {
                                displayNote = `${parsedMeta.title || 'Tugas Delegasi'}${
                                  parsedMeta.city ? ` • ${parsedMeta.city}` : ''
                                }${parsedMeta.note ? ` — ${parsedMeta.note}` : ''}`;
                              }
                            } catch {}
                          }

                          const dateStr = formatDateTimeWIB(att.scanned_at);

                          return (
                            <div
                              key={att.id}
                              className="p-4 rounded-2xl bg-white/90 backdrop-blur-md border border-white ring-1 ring-slate-900/5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-extrabold text-slate-900">
                                    {att.event_title}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                    {att.event_category}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-400 flex items-center gap-1 font-medium">
                                  <Clock className="w-3 h-3" />
                                  <span>{dateStr}</span>
                                </p>
                                {displayNote && (
                                  <p className="text-[11px] text-slate-500 italic truncate max-w-xs sm:max-w-md">
                                    Keterangan: {displayNote}
                                  </p>
                                )}
                              </div>

                              <div className="shrink-0 self-start sm:self-center">
                                {isHadir && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-black">
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    <span>Hadir (+{att.event_points || 10} Poin)</span>
                                  </span>
                                )}
                                {isDelegasi && att.verified && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-black">
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    <span>Delegasi Disetujui (+{att.event_points || pointSettings.delegasiPoints} Poin)</span>
                                  </span>
                                )}
                                {isDelegasi && !att.verified && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                                    <Hourglass className="w-3.5 h-3.5" />
                                    <span>Menunggu Verifikasi</span>
                                  </span>
                                )}
                                {isIzin && att.verified && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    <span>Izin Disetujui (+{pointSettings.izinSakitPoints ?? 30} Poin)</span>
                                  </span>
                                )}
                                {isIzin && !att.verified && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                                    <Hourglass className="w-3.5 h-3.5" />
                                    <span>Izin Menunggu Verifikasi</span>
                                  </span>
                                )}
                                {isSakit && att.verified && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    <span>Sakit Disetujui (+{pointSettings.izinSakitPoints ?? 30} Poin)</span>
                                  </span>
                                )}
                                {isSakit && !att.verified && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                                    <Hourglass className="w-3.5 h-3.5" />
                                    <span>Sakit Menunggu Verifikasi</span>
                                  </span>
                                )}
                                {att.status === 'alfa' && (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                                    <span>Alfa (0 Poin)</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {totalHistoryPages > 1 && (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/80">
                        <button
                          type="button"
                          onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                          disabled={safeHistoryPage <= 1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Sebelumnya
                        </button>
                        <span className="text-[11px] font-bold text-slate-500">
                          Halaman {safeHistoryPage} dari {totalHistoryPages}
                        </span>
                        <button
                          type="button"
                          onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                          disabled={safeHistoryPage >= totalHistoryPages}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Berikutnya
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: LEADERBOARD POIN KEAKTIFAN */}
                {activeTab === 'leaderboard' && (() => {
                  const isKadiv = profile.role === 'kadiv' || user.role === 'kadiv';
                  const isBphOrSuper = profile.role === 'admin' || user.role === 'admin' || profile.role === 'superadmin' || user.role === 'superadmin';
                  const isMember = !isKadiv && !isBphOrSuper;
                  const kadivDivision = profile.division || user.division || 'Publikasi dan Sosialisasi';
                  const isLeaderboardLocked = isMember && !leaderboardPublish.isPublished;

                  // 1. TAMPILAN TERKUNCI UNTUK ANGGOTA BIASA (JIKA BELUM DITERBITKAN)
                  if (isLeaderboardLocked) {
                    return (
                      <div className="space-y-4 animate-in fade-in duration-200">
                        <div className="p-8 sm:p-12 rounded-[32px] bg-gradient-to-br from-slate-50 via-blue-50/40 to-indigo-50/30 border-2 border-dashed border-blue-200/90 text-center space-y-4">
                          <div className="w-16 h-16 rounded-3xl bg-blue-100 text-blue-700 mx-auto flex items-center justify-center shadow-inner">
                            <Lock className="w-8 h-8 text-blue-600" />
                          </div>
                          <div className="space-y-1.5 max-w-md mx-auto">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-100 text-blue-800 text-[10px] font-black uppercase tracking-wider">
                              <span>Periode Rekapitulasi Internal</span>
                            </div>
                            <h4 className="text-base sm:text-lg font-black text-slate-900">
                              Leaderboard Belum Diterbitkan
                            </h4>
                            <p className="text-xs text-slate-500 leading-relaxed">
                              Papan peringkat keaktifan semester ini sedang dalam periode rekapitulasi dan evaluasi berkala oleh BPH. Leaderboard resmi akan dibuka dan diterbitkan oleh Pengurus Harian menjelang akhir periode beasiswa.
                            </p>
                          </div>
                          <div className="p-4 rounded-2xl bg-white border border-blue-200/80 shadow-xs max-w-lg mx-auto text-left flex items-start gap-3">
                            <Sparkles className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                            <div className="text-xs text-slate-600 space-y-1">
                              <p className="font-extrabold text-slate-800">Poin Mandiri Anda Tetap Tercatat Aman</p>
                              <p className="text-[11px] leading-relaxed text-slate-500">
                                Anda tetap dapat memantau perolehan poin mandiri, riwayat kegiatan, dan predikat keaktifan melalui kartu profil di atas. Ikutilah seluruh kegiatan dan proker GenBI UNMA dengan tulus dan penuh dedikasi!
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // 2. TAMPILAN LEADERBOARD UNTUK KADIV (DIVISI SENDIRI) ATAU ANGGOTA (JIKA SUDAH TERBIT)
                  const effectiveDivision = isKadiv ? kadivDivision : selectedLeaderboardDivision;
                  const rankedMembers = leaderboard
                    .filter((m) => !isSuperAdminAccount(m))
                    .map((m) => sanitizeMemberIdentity(m));
                  const divisionMembers = rankedMembers.filter(
                      (m) => effectiveDivision === 'Semua' || m.division === effectiveDivision
                    );

                  // Deteksi anggota bermasalah / jarang hadir khusus untuk Kepala Divisi
                  const lowActiveMembers = isKadiv
                    ? divisionMembers.filter(
                        (m) => m.predicate === 'Perlu Pembinaan'
                      )
                    : [];

                  return (
                    <div className="space-y-4 animate-in fade-in duration-200">
                      {/* Header Banner Leaderboard */}
                      <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-blue-500/10 to-indigo-500/10 border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 bg-amber-400 text-slate-950 rounded-xl shadow-xs">
                            {isKadiv ? <Briefcase className="w-5 h-5 text-slate-950" /> : <Trophy className="w-5 h-5" />}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs sm:text-sm font-black text-slate-900">
                                {isKadiv
                                  ? `Klasemen Keaktifan Divisi ${kadivDivision}`
                                  : 'Peringkat Keaktifan GenBI UNMA'}
                              </h4>
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {isKadiv
                                ? 'Nomor peringkat mengacu pada seluruh anggota GenBI UNMA.'
                                : 'Evaluasi real-time penilaian keaktifan untuk monitoring BPH'}
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={fetchLeaderboard}
                          disabled={isLoadingLeaderboard}
                          className="p-2 bg-white rounded-xl border border-slate-200 text-slate-600 hover:text-blue-600 transition shadow-xs cursor-pointer self-start sm:self-center"
                          title="Segarkan data peringkat"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLeaderboard ? 'animate-spin' : ''}`} />
                        </button>
                      </div>

                      {/* Notifikasi Monitoring Khusus Kadiv jika ada anggota bermasalah */}
                      {isKadiv && lowActiveMembers.length > 0 && (
                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 shadow-xs">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <p className="font-black text-amber-950">
                              Perhatian Kadiv: {lowActiveMembers.length} Anggota Memerlukan Pembinaan Keaktifan
                            </p>
                            <p className="text-[11px] text-amber-800 leading-relaxed">
                              Anggota dengan predikat Perlu Pembinaan:{' '}
                              <strong className="text-amber-950">
                                {lowActiveMembers.map((m) => m.full_name).join(', ')}
                              </strong>
                              .
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Podium Spotlight: Top 3 */}
                      {effectiveDivision === 'Semua' && divisionMembers.length >= 3 && (() => {
                        const topThree = divisionMembers
                          .slice()
                          .sort((a, b) => b.total_points - a.total_points)
                          .slice(0, 3);
                        if (topThree.some((member, index) => evaluationRank(member.total_points, rankedMembers) !== index + 1) ||
                            rankedMembers.filter((member) => member.total_points === topThree[2].total_points).length > 1) {
                          return null;
                        }
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {/* Juara 2 (Perak) */}
                            <div className="order-2 sm:order-1 p-3.5 rounded-2xl bg-white/95 border border-slate-200 shadow-xs flex flex-col justify-between relative overflow-hidden">
                              <div className="flex items-center justify-between mb-2">
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black border border-slate-200">
                                  #2 Runner Up
                                </span>
                                <span className="font-black text-xs text-blue-600">
                                  +{topThree[1]?.total_points} P
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                {topThree[1]?.avatar_url ? (
                                  <img
                                    src={topThree[1].avatar_url}
                                    alt={topThree[1].full_name}
                                    className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 shadow-xs"
                                    crossOrigin="anonymous"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200">
                                    {topThree[1]?.full_name?.charAt(0)}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <h5 className="font-extrabold text-xs text-slate-900 line-clamp-1">
                                    {topThree[1]?.full_name}
                                  </h5>
                                  <p className="text-[10px] text-slate-400 line-clamp-1">
                                    {topThree[1]?.division}
                                  </p>
                                </div>
                              </div>
                            </div>

                            {/* Juara 1: Teraktif (Emas) */}
                            <div className="order-1 sm:order-2 p-4 rounded-2xl bg-gradient-to-br from-amber-500/15 via-yellow-500/10 to-amber-600/15 border-2 border-amber-300 shadow-sm flex flex-col justify-between relative overflow-hidden">
                              <div className="flex items-center justify-between mb-2">
                                <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black shadow-xs flex items-center gap-1">
                                  <Crown className="w-3 h-3 text-slate-950" />
                                  <span>{isKadiv ? 'Peringkat #1 Divisi' : 'GenBI of the Month'}</span>
                                </span>
                                <span className="font-black text-sm text-amber-900">
                                  +{topThree[0]?.total_points} P
                                </span>
                              </div>
                              <div className="flex items-center gap-3">
                                {topThree[0]?.avatar_url ? (
                                  <img
                                    src={topThree[0].avatar_url}
                                    alt={topThree[0].full_name}
                                    className="w-12 h-12 rounded-full object-cover shrink-0 border-2 border-amber-300 shadow-sm"
                                    crossOrigin="anonymous"
                                  />
                                ) : (
                                  <div className="w-12 h-12 rounded-full bg-amber-300 text-amber-950 font-black text-sm flex items-center justify-center shrink-0 border-2 border-amber-400 shadow-sm">
                                    {topThree[0]?.full_name?.charAt(0)}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <h5 className="font-black text-sm text-slate-900 line-clamp-1">
                                    {topThree[0]?.full_name}
                                  </h5>
                                  <p className="text-[10px] font-semibold text-slate-600 line-clamp-1">
                                    {topThree[0]?.division}
                                  </p>
                                  {topThree[0]?.attendance_percentage === 100 && (
                                    <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                                      ✓ 100% Kehadiran Proker
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Juara 3 (Perunggu) */}
                            <div className="order-3 p-3.5 rounded-2xl bg-white/95 border border-slate-200 shadow-xs flex flex-col justify-between relative overflow-hidden">
                              <div className="flex items-center justify-between mb-2">
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-black border border-amber-200">
                                  #3 Top Contributor
                                </span>
                                <span className="font-black text-xs text-blue-600">
                                  +{topThree[2]?.total_points} P
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                {topThree[2]?.avatar_url ? (
                                  <img
                                    src={topThree[2].avatar_url}
                                    alt={topThree[2].full_name}
                                    className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 shadow-xs"
                                    crossOrigin="anonymous"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200">
                                    {topThree[2]?.full_name?.charAt(0)}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <h5 className="font-extrabold text-xs text-slate-900 line-clamp-1">
                                    {topThree[2]?.full_name}
                                  </h5>
                                  <p className="text-[10px] text-slate-400 line-clamp-1">
                                    {topThree[2]?.division}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Filter Divisi & Urutan Poin */}
                      <div className="p-3 bg-white/90 backdrop-blur-md rounded-2xl border border-slate-200/80 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                          <span className="flex items-center gap-1">
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>{isKadiv ? 'Pengurutan Skor' : 'Filter & Urutkan'}</span>
                          </span>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => setLeaderboardSortOrder('highest')}
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition ${
                                leaderboardSortOrder === 'highest'
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              Poin Tertinggi &darr;
                            </button>
                            <button
                              type="button"
                              onClick={() => setLeaderboardSortOrder('lowest')}
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition ${
                                leaderboardSortOrder === 'lowest'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              Paling Rendah &uarr;
                            </button>
                          </div>
                        </div>

                        {/* Pill Pilihan Divisi: Terkunci untuk Kadiv, Terbuka untuk BPH/Anggota yang terbit */}
                        {isKadiv ? (
                          <div className="flex items-center text-[11px] pt-0.5">
                            <span className="px-2.5 py-1 rounded-xl font-bold bg-amber-500 text-slate-950 inline-flex items-center gap-1.5 shadow-xs">
                              <Briefcase className="w-3 h-3 text-slate-950 shrink-0" />
                              <span>Divisi {kadivDivision}</span>
                            </span>
                          </div>
                        ) : (
                          <div className="flex gap-1.5 overflow-x-auto pb-1 text-[11px]">
                            {[
                              'Semua',
                              'Publikasi dan Sosialisasi',
                              'Lingkungan Hidup',
                              'Pendidikan',
                              'Pengabdian Masyarakat',
                              'Kewirausahaan',
                              'BPH',
                            ].map((divName) => (
                              <button
                                key={divName}
                                type="button"
                                onClick={() => setSelectedLeaderboardDivision(divName)}
                                className={`px-2.5 py-1 rounded-xl whitespace-nowrap font-bold transition cursor-pointer ${
                                  selectedLeaderboardDivision === divName
                                    ? 'bg-slate-900 text-white shadow-xs'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {divName}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Filtered & Sorted Leaderboard Data */}
                      {(() => {
                        const filtered = divisionMembers
                          .slice()
                          .sort((a, b) =>
                            leaderboardSortOrder === 'highest'
                              ? b.total_points - a.total_points
                              : a.total_points - b.total_points
                          );

                        if (filtered.length === 0) {
                          return (
                            <div className="p-8 text-center text-xs text-slate-400 bg-white/70 rounded-2xl border border-dashed border-slate-200">
                              Tidak ada anggota di divisi ini yang ditemukan.
                            </div>
                          );
                        }

                        return (
                          <div className="space-y-2">
                            {filtered.map((member) => {
                              const isCurrentUser = member.user_id === user.id;
                              const rankNumber = evaluationRank(member.total_points, rankedMembers);

                              const statusBadge =
                                member.predicate === 'Sangat Aktif' ? (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                                    Sangat Aktif
                                  </span>
                                ) : member.predicate === 'Aktif' ? (
                                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                                    Aktif
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black">
                                    Perlu Pembinaan
                                  </span>
                                );

                              return (
                                <div
                                  key={member.user_id}
                                  className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                                    isCurrentUser
                                      ? 'bg-blue-50/90 border-blue-300 ring-2 ring-blue-500/20 shadow-xs'
                                      : 'bg-white/90 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <span
                                      className={`w-7 h-7 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${
                                        rankNumber === 1 && leaderboardSortOrder === 'highest'
                                          ? 'bg-amber-400 text-slate-950 shadow-xs'
                                          : rankNumber === 2 && leaderboardSortOrder === 'highest'
                                          ? 'bg-slate-300 text-slate-800'
                                          : rankNumber === 3 && leaderboardSortOrder === 'highest'
                                          ? 'bg-amber-700 text-white'
                                          : 'bg-slate-100 text-slate-600'
                                      }`}
                                    >
                                      {rankNumber}
                                    </span>

                                    {member.avatar_url ? (
                                      <img
                                        src={member.avatar_url}
                                        alt=""
                                        className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200"
                                      />
                                    ) : (
                                      <div className="w-7 h-7 rounded-full bg-slate-200/80 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200">
                                        {member.full_name?.charAt(0)}
                                      </div>
                                    )}

                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-black text-slate-900 truncate">
                                          {member.full_name}
                                        </span>
                                        {isCurrentUser && (
                                          <span className="px-1.5 py-0.2 bg-blue-600 text-white rounded text-[9px] font-bold">
                                            Anda
                                          </span>
                                        )}
                                        {(member.role === 'admin' || member.division === 'BPH') && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 bg-purple-100 text-purple-800 border border-purple-200 rounded text-[9px] font-bold uppercase">
                                            BPH
                                          </span>
                                        )}
                                        {member.role === 'kadiv' && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded text-[9px] font-bold uppercase">
                                            Kadiv
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[10px] text-slate-400 font-medium">
                                        NPM {member.npm || member.nim} &bull; {member.division}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex flex-col items-end shrink-0 gap-1">
                                    <div className="flex items-baseline gap-1">
                                      <span className="text-sm font-black text-slate-900">
                                        {member.total_points}
                                      </span>
                                      <span className="text-[10px] font-bold text-slate-400">Poin</span>
                                    </div>
                                    {statusBadge}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* TAB KHUSUS REWARD MUBES & VOTING BPH */}
                {activeTab === 'mubes-awards' && (
                  <MubesAwardsMemberView
                    currentUser={profile}
                    bphMembers={leaderboard.filter((m) => {
                      const jab = ((m as any).jabatan || '').toLowerCase();
                      const div = (m.division || '').toLowerCase();
                      const role = m.role || '';
                      return role === 'admin' || div === 'bph' || jab.includes('bph') || jab === 'ketua' || jab === 'wakil ketua';
                    })}
                    onToast={showToast}
                  />
                )}

                {/* TAB 5: PANDUAN TIER & SISTEM POIN */}
                {activeTab === 'tiers' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 md:hidden">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('mubes-awards');
                          fetchMubesAwardsCloud();
                        }}
                        className="flex min-h-20 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm font-semibold text-slate-800 shadow-sm"
                      >
                        <Award className="h-5 w-5 text-amber-600" aria-hidden="true" />
                        Reward Mubes
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowProfileModal(true)}
                        className="flex min-h-20 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm font-semibold text-slate-800 shadow-sm"
                      >
                        <User className="h-5 w-5 text-blue-600" aria-hidden="true" />
                        Profil
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowIzinModal(true);
                          setIzinSuccess(false);
                        }}
                        className="flex min-h-20 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm font-semibold text-slate-800 shadow-sm"
                      >
                        <FileText className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                        Ajukan izin
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDelegasiModal(true);
                          setDelegasiSuccess(false);
                        }}
                        className="flex min-h-20 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm font-semibold text-slate-800 shadow-sm"
                      >
                        <Briefcase className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                        Delegasi
                      </button>
                    </div>

                    <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Pedoman keaktifan
                      </h4>
                      <p className="text-xs text-slate-500">
                        Status dihitung dari kehadiran, delegasi, dan evaluasi BPH.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex items-start gap-3">
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-600 text-white font-black text-[11px] shrink-0">
                          Sangat Aktif
                        </span>
                        <p className="text-[11px] text-emerald-900 leading-relaxed">
                          Kehadiran konsisten (&ge; 75%) serta aktif berkontribusi dalam proker, delegasi, dan koordinasi tim. Memenuhi syarat prioritas rekomendasi beasiswa.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-start gap-3">
                        <span className="px-2.5 py-1 rounded-xl bg-blue-600 text-white font-black text-[11px] shrink-0">
                          Aktif
                        </span>
                        <p className="text-[11px] text-blue-900 leading-relaxed">
                          Memenuhi batas aman evaluasi (&ge; 50%). Tetap pertahankan kehadiran dan keaktifan pada agenda proker berikutnya.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 flex items-start gap-3">
                        <span className="px-2.5 py-1 rounded-xl bg-rose-600 text-white font-black text-[11px] shrink-0">
                          Perlu Pembinaan
                        </span>
                        <p className="text-[11px] text-rose-900 leading-relaxed">
                          Kehadiran dan keaktifan berada di bawah standar minimum (&lt; 50%). Akan ditindaklanjuti melalui pembinaan khusus bersama BPH.
                        </p>
                      </div>
                    </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>

        {/* Footer Hak Cipta SIMAK GenBI & PD-Dev */}
        <Footer className="w-full border-t border-slate-200/80 bg-white/70 backdrop-blur-md text-slate-700" />
      </div>

      <MobileBottomNav
        activeId={activeTab}
        items={[
          {
            id: 'events',
            label: 'Agenda',
            icon: CalendarDays,
            badge: events.filter((event) => event.is_active).length,
            onSelect: () => {
              setActiveTab('events');
              setAgendaPage(1);
            },
          },
          {
            id: 'history',
            label: 'Riwayat',
            icon: Clock,
            onSelect: () => {
              setActiveTab('history');
              setHistoryPage(1);
            },
          },
          {
            id: 'attendance',
            label: 'Presensi',
            icon: ScanLine,
            onSelect: () => {
              isProcessingScanRef.current = false;
              setShowScanModal(true);
              setScannerMessage(null);
            },
          },
          {
            id: 'leaderboard',
            label: 'Peringkat',
            icon: Trophy,
            onSelect: () => {
              setActiveTab('leaderboard');
              fetchLeaderboard();
            },
          },
          {
            id: 'tiers',
            label: 'Lainnya',
            icon: Settings,
            onSelect: () => setActiveTab('tiers'),
          },
        ]}
      />

      {/* Modal ID QR Anggota (High-Res Digital Stamp) */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-5 text-center relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowQrModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-black mb-2">
                PRESENSI DIGITAL RESMI
              </span>
              <h3 className="text-base font-black text-slate-900 leading-tight">
                {profile.fullName}
              </h3>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                NPM {profile.npm || profile.nim} &bull; {profile.division}
              </p>
            </div>

            <div className="mx-auto w-56 h-56 bg-white p-4 rounded-3xl border-2 border-dashed border-blue-500 flex flex-col items-center justify-center shadow-inner relative group">
              <QRCodeSVG
                value={`GENBI-MEMBER:${profile.id}:${profile.npm || profile.nim}:${profile.division}`}
                size={180}
                level="H"
                includeMargin={false}
              />
            </div>

            <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500 font-bold">
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
              <span>
                Token berganti dinamis dalam <strong className="text-blue-600 font-black">{qrCodeTimer}s</strong>
              </span>
            </div>

            <p className="text-[11px] text-slate-400">
              Tunjukkan QR Code ini ke petugas absensi saat kegiatan offline berlangsung di kampus.
            </p>
          </div>
        </div>
      )}

      {/* Modal Presensi QR (Live Camera Scanner Viewfinder + Manual Input) */}
      {showScanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 text-center relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => {
                isProcessingScanRef.current = false;
                setShowScanModal(false);
                stopCameraScanner();
              }}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="text-base font-black text-slate-900">Presensi Sesi Kegiatan</h3>
              <p className="text-xs text-slate-500">Scan QR Code panitia atau masukkan kode token sesi</p>
            </div>

            {/* Toggle Mode Scanner */}
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold text-slate-600">
              <button
                type="button"
                onClick={() => setScanMode('camera')}
                className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  scanMode === 'camera' ? 'bg-white text-blue-600 shadow-xs' : 'hover:text-slate-900'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Kamera Scanner</span>
              </button>
              <button
                type="button"
                onClick={() => setScanMode('manual')}
                className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  scanMode === 'manual' ? 'bg-white text-blue-600 shadow-xs' : 'hover:text-slate-900'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>Kode Token</span>
              </button>
            </div>

            {/* Pesan status / error */}
            {scannerMessage && (
              <div
                className={`p-3 rounded-xl text-xs font-medium text-left flex items-start gap-2 ${
                  scannerMessage.type === 'success'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border border-rose-200 text-rose-700'
                }`}
              >
                {scannerMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                )}
                <span>{scannerMessage.text}</span>
              </div>
            )}

            {scanMode === 'camera' ? (
              <div className="space-y-3">
                {/* Viewfinder Kamera Scanner Real-Time (Persegi 1:1 Clean) */}
                <div className="relative w-full max-w-[270px] aspect-square mx-auto rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-inner flex items-center justify-center">
                  {/* Container Html5Qrcode video */}
                  <div
                    id="qr-reader"
                    className="w-full h-full flex items-center justify-center"
                  />

                  {/* Loading State saat inisialisasi kamera */}
                  {(isCameraStarting || (!isCameraActive && !cameraError)) && (
                    <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center text-white gap-2 p-4 z-20">
                      <RefreshCw className="w-6 h-6 text-blue-400 animate-spin" />
                      <span className="text-xs font-bold">Mengaktifkan Kamera Scanner...</span>
                    </div>
                  )}

                  {/* Tampilan Error Kamera / HTTPS Warning */}
                  {cameraError && (
                    <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center text-center p-4 z-20 text-white space-y-2">
                      <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
                      <h4 className="text-xs font-bold text-amber-200">Kamera Belum Aktif</h4>
                      <p className="text-[11px] text-slate-300 leading-snug line-clamp-3">
                        {cameraError}
                      </p>
                      <button
                        type="button"
                        onClick={() => startCameraScanner(cameraFacing)}
                        className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Coba Buka Kamera Lagi</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Input Kamera File Foto Alternatif */}
                <input
                  type="file"
                  ref={qrImageInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={handleScanFromImageFile}
                />
                <div id="qr-reader-file-temp" style={{ display: 'none' }} />

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = cameraFacing === 'environment' ? 'user' : 'environment';
                      setCameraFacing(next);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Ganti Kamera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => qrImageInputRef.current?.click()}
                    disabled={isScanningImage || isSubmittingAttendance}
                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  >
                    <span>{isScanningImage ? 'Membaca QR...' : 'Pilih Foto QR'}</span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-400 font-medium">
                  Arahkan kamera ke QR Code kegiatan yang ditampilkan panitia.
                </p>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleProcessAttendanceToken(manualToken);
                }}
                className="space-y-3 text-left pt-2"
              >
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    Masukkan Kode QR Token
                  </label>
                  <input
                    type="text"
                    required
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                    placeholder="Contoh: GENPEKA-VOL2-TAJUR"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmittingAttendance}
                  className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/25 disabled:opacity-60 cursor-pointer"
                >
                  {isSubmittingAttendance ? 'Memvalidasi...' : 'Verifikasi Presensi Sekarang'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* POP-UP NOTIFIKASI BERHASIL PRESENSI & POIN MASUK KE LEADERBOARD */}
      {/* ======================================================== */}
      {showSuccessModal && attendanceSuccessData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl relative border border-slate-100 max-h-[90vh] overflow-y-auto overflow-x-hidden text-center space-y-4">
            {/* Visual Ambient Glow */}
            <div className="absolute -top-16 -right-16 w-44 h-44 rounded-full bg-amber-400/20 blur-2xl pointer-events-none" />
            <div className="absolute -bottom-12 -left-12 w-40 h-40 rounded-full bg-emerald-400/20 blur-2xl pointer-events-none" />

            <button
              onClick={() => setShowSuccessModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer z-10"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Celebratory Icon Badge */}
            <div className="relative mx-auto w-18 h-18 flex items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20">
                <CheckCircle2 className="w-9 h-9 text-white" />
              </div>
            </div>

            {/* Judul & Pesan */}
            <div>
              <span className="inline-block px-3 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold mb-1.5">
                Presensi Terverifikasi
              </span>
              <h3 className="text-xl font-extrabold text-slate-900 tracking-tight">
                Presensi Berhasil
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-1">
                Kehadiran Anda telah resmi dicatat dan poin langsung ditambahkan ke Leaderboard.
              </p>
            </div>

            {/* Rincian Kegiatan & Perolehan Poin */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-left space-y-3">
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-bold text-[10px]">
                    {attendanceSuccessData.category}
                  </span>
                  <span className="text-[11px] text-slate-400 font-medium">
                    {attendanceSuccessData.scannedAt}
                  </span>
                </div>
                <h4 className="text-xs font-black text-slate-900 leading-snug">
                  {attendanceSuccessData.eventTitle}
                </h4>
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
                <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Poin Diperoleh</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white font-black text-xs shadow-xs">
                  +{attendanceSuccessData.pointsAdded} Poin
                </span>
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold uppercase tracking-wider">
                    Total Poin Anda Sekarang
                  </span>
                  <span className="text-base font-black text-blue-700">
                    {attendanceSuccessData.totalPoints} Poin
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block font-bold uppercase tracking-wider">
                    Status Predikat
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                    {attendanceSuccessData.predicate}
                  </span>
                </div>
              </div>

              {attendanceSuccessData.locationNote && (
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 pt-1">
                  <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="truncate">{attendanceSuccessData.locationNote}</span>
                </div>
              )}
            </div>

            {/* Tombol Aksi */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowSuccessModal(false);
                  setActiveTab('leaderboard');
                  window.scrollTo({ top: 400, behavior: 'smooth' });
                }}
                className="w-full py-3 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs rounded-2xl shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
              >
                <Trophy className="w-4 h-4 text-amber-300" />
                <span>Lihat Peringkat di Leaderboard</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSuccessModal(false)}
                className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ajukan Izin */}
      {showIzinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => {
                setShowIzinModal(false);
                setIzinSuccess(false);
              }}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="text-base font-black text-slate-900">Form Izin / Dispensasi</h3>
              <p className="text-xs text-slate-500">Pemberitahuan resmi berhalangan hadir agenda GenBI</p>
            </div>

            {izinSuccess ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <h4 className="text-xs font-bold text-emerald-900">Pengajuan Berhasil Disimpan</h4>
                <p className="text-[11px] text-emerald-700">
                  Data permohonan izin Anda berhasil tercatat di sistem dan diteruskan ke Pengurus BPH untuk diverifikasi.
                </p>
                <button
                  onClick={() => {
                    setShowIzinModal(false);
                    setIzinSuccess(false);
                  }}
                  className="mt-2 w-full py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            ) : events.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
                <ShieldAlert className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-600 font-medium">
                  Saat ini belum ada agenda kegiatan aktif untuk diajukan dispensasi.
                </p>
                <button
                  type="button"
                  onClick={() => setShowIzinModal(false)}
                  className="px-4 py-2 bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-left">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Pilih Agenda Kegiatan</label>
                  <select
                    value={selectedEventId}
                    onChange={(e) => setSelectedEventId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  >
                    {events.filter((ag) => ag.is_active !== false).map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.title} (+{ag.points} Poin)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Jenis Pengajuan (Standar BPH)</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setJenisIzin('izin');
                        setAlasanIzin('Keperluan Keluarga Mendesak / Akademik');
                      }}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        jenisIzin === 'izin'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Izin (+30 Poin)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setJenisIzin('sakit');
                        setAlasanIzin('Sakit dengan Surat Keterangan Dokter');
                      }}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        jenisIzin === 'sakit'
                          ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Sakit (+30 Poin)
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Kategori Alasan</label>
                  <select
                    value={alasanIzin}
                    onChange={(e) => setAlasanIzin(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  >
                    <option value="Sakit dengan Surat Keterangan Dokter">Sakit (Surat Dokter / Medis)</option>
                    <option value="Jadwal Kuliah / Praktikum Wajib Bentrok">Tugas Kuliah / Praktikum Wajib Kampus</option>
                    <option value="Keperluan Keluarga Mendesak">Keperluan Keluarga Mendesak</option>
                    <option value="Keperluan Kerjaan">Keperluan Kerjaan</option>
                    <option value="Tugas Institusi / Delegasi Kampus">Tugas Khusus Rektorat / Fakultas</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase flex items-center justify-between">
                    <span>Keterangan Alasan Izin *</span>
                    <span className="text-[10px] text-slate-400 font-normal">Min. 5 karakter</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={keteranganIzin}
                    onChange={(e) => setKeteranganIzin(e.target.value)}
                    placeholder="Contoh: Mengikuti ujian susulan praktikum fisika"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                {/* Upload Bukti File Langsung atau Tautan URL */}
                <div className="space-y-1.5 p-3 rounded-2xl bg-blue-50/60 border border-blue-200/70">
                  <label className="text-[11px] font-bold text-slate-700 uppercase flex items-center justify-between">
                    <span>Unggah Berkas Bukti / Surat *</span>
                    <span className="text-[10px] text-blue-600 font-semibold">Foto / PDF</span>
                  </label>
                  
                  <div className="flex items-center gap-2">
                    <input
                      ref={proofFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setProofFile(file);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => proofFileInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-white border border-dashed border-blue-400 rounded-xl text-xs font-bold text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="truncate max-w-[200px]">
                        {proofFile ? `${proofFile.name} (${(proofFile.size / 1024).toFixed(0)} KB)` : 'Pilih File Surat Dokter / Tugas'}
                      </span>
                    </button>

                    {proofFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setProofFile(null);
                          if (proofFileInputRef.current) proofFileInputRef.current.value = '';
                        }}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg text-xs font-bold cursor-pointer"
                        title="Batal pilih file"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                </div>

                <button
                  type="button"
                  onClick={handleAjukanIzin}
                  disabled={isUploadingProof}
                  className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/25 transition cursor-pointer mt-1 disabled:opacity-70 flex items-center justify-center gap-2"
                >
                  {isUploadingProof ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Mengunggah Berkas ke Drive...</span>
                    </>
                  ) : (
                    <span>Kirim Pengajuan Izin</span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Presensi Tugas Delegasi Bank Indonesia (Wilayah 9 & 10 Ciayumajakuning) */}
      {showDelegasiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[92vh] flex flex-col">
            <button
              onClick={() => {
                setShowDelegasiModal(false);
                setDelegasiSuccess(false);
              }}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="text-base font-black text-slate-900">
                Presensi Tugas Delegasi BI
              </h3>
              <p className="text-xs text-slate-500">
                Perwakilan agenda Bank Indonesia (+{pointSettings.delegasiPoints} Poin)
              </p>
            </div>

            {delegasiSuccess ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <h4 className="text-xs font-bold text-emerald-900">Pengajuan Berhasil Disimpan</h4>
                <p className="text-[11px] text-emerald-700">
                  Laporan tugas delegasi berhasil dikirim dan diteruskan ke Pengurus BPH untuk diverifikasi.
                </p>
                <button
                  onClick={() => {
                    setShowDelegasiModal(false);
                    setDelegasiSuccess(false);
                  }}
                  className="mt-2 w-full py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-left overflow-y-auto pr-0.5 flex-1">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    Nama Agenda / Kegiatan
                  </label>
                  <input
                    type="text"
                    required
                    value={delegasiTitle}
                    onChange={(e) => setDelegasiTitle(e.target.value)}
                    placeholder="Contoh: Diseminasi CBP Rupiah"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    Wilayah Penugasan
                  </label>
                  <select
                    value={delegasiCity}
                    onChange={(e) => setDelegasiCity(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 font-medium"
                  >
                    <option value="Kantor Perwakilan BI Cirebon">KPw BI Cirebon</option>
                    <option value="Kota Cirebon">Kota Cirebon</option>
                    <option value="Kabupaten Cirebon">Kab. Cirebon</option>
                    <option value="Kabupaten Kuningan">Kab. Kuningan</option>
                    <option value="Kabupaten Indramayu">Kab. Indramayu</option>
                    <option value="Kabupaten Majalengka">Kab. Majalengka</option>
                    <option value="Luar Wilayah (Penugasan Khusus BI)">Luar Wilayah (Khusus)</option>
                  </select>
                </div>

                {/* Lokasi GPS Ringkas */}
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0 pr-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="text-[11px] font-semibold text-slate-700 truncate">
                      {delegasiGps ? `GPS: ${delegasiGps.lat}, ${delegasiGps.lng}` : 'Kunci lokasi Anda'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleFetchDelegasiGps}
                    disabled={isFetchingDelegasiGps}
                    className="text-[10px] px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold transition cursor-pointer shrink-0"
                  >
                    {isFetchingDelegasiGps ? 'Mendeteksi...' : delegasiGps ? 'Ubah' : 'Kunci GPS'}
                  </button>
                </div>

                {/* Deskripsi Penugasan */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    Keterangan Tugas
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={delegasiNote}
                    onChange={(e) => setDelegasiNote(e.target.value)}
                    placeholder="Contoh: Perwakilan LO acara"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                {/* Unggah Foto / Kamera Langsung */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    Foto Bukti Kegiatan
                  </label>
                  <input
                    ref={delegasiCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const file = e.target.files?.[0];
                      if (file) {
                        setDelegasiFile(file);
                      }
                    }}
                    className="hidden"
                  />
                  <input
                    ref={delegasiFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const file = e.target.files?.[0];
                      if (file) {
                        setDelegasiFile(file);
                      }
                    }}
                    className="hidden"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        delegasiCameraInputRef.current?.click();
                      }}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl text-xs font-bold text-blue-700 transition cursor-pointer"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>Kamera</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        delegasiFileInputRef.current?.click();
                      }}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 transition cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>Galeri</span>
                    </button>
                  </div>

                  {delegasiFile && (
                    <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 font-semibold">
                      <span className="truncate pr-2">{delegasiFile.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDelegasiFile(null);
                          if (delegasiFileInputRef.current) delegasiFileInputRef.current.value = '';
                          if (delegasiCameraInputRef.current) delegasiCameraInputRef.current.value = '';
                        }}
                        className="p-0.5 text-emerald-600 hover:text-emerald-900 cursor-pointer shrink-0"
                        title="Hapus foto terpilih"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleAjukanDelegasi}
                  disabled={isUploadingDelegasi}
                  className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/20 transition disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2 mt-2"
                >
                  {isUploadingDelegasi ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Mengirim...</span>
                    </>
                  ) : (
                    <span>Kirim Presensi Delegasi</span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Pengaturan Profil Anggota */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-[32px] bg-white p-5 sm:p-7 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowProfileModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-left">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-black uppercase tracking-wider mb-1">
                Data Anggota Resmi
              </div>
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                Pengaturan Profil Pribadi
              </h3>
              <p className="text-xs text-slate-500">
                Lengkapi nomor WhatsApp, program studi, dan biodata profil Anda.
              </p>
            </div>

            {/* Foto Profil Anggota & ID Card */}
            <div className="flex items-center gap-4 p-3 rounded-2xl bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-slate-50 border border-blue-100/80">
              <div
                onClick={() => avatarFileInputRef.current?.click()}
                className="group relative w-16 h-16 rounded-full shrink-0 p-0.5 bg-gradient-to-tr from-blue-600 to-indigo-600 shadow-md cursor-pointer"
                title="Pilih foto profil"
              >
                <div className="w-full h-full rounded-full bg-slate-900 border-2 border-white flex items-center justify-center text-white font-black text-xl uppercase overflow-hidden">
                  {profile.avatarUrl ? (
                    <img src={profile.avatarUrl} alt={profile.fullName} className="w-full h-full object-cover" />
                  ) : (
                    profile.fullName.charAt(0)
                  )}
                </div>
                <div className="absolute inset-0 bg-slate-950/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <Camera className="w-5 h-5 text-white" />
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  Foto ID Card & Profil
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Foto otomatis tersinkronisasi dengan ID Card dan akun Anda.
                </p>
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => avatarFileInputRef.current?.click()}
                    disabled={isUploadingAvatar}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-3 h-3" />
                    <span>{isUploadingAvatar ? 'Memproses...' : profile.avatarUrl ? 'Ganti Foto' : 'Unggah Foto'}</span>
                  </button>
                  {profile.avatarUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveAvatar}
                      disabled={isUploadingAvatar}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-bold transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3 pt-1">
              {/* Nama Lengkap */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    placeholder="Nama Lengkap Anda"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>
              </div>

              {/* NPM & Divisi (Readonly SK) */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    NPM (Terkunci SK)
                  </label>
                  <input
                    type="text"
                    disabled
                    value={profile.npm || profile.nim}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-100 text-slate-500 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">
                    Divisi (Terkunci SK)
                  </label>
                  <input
                    type="text"
                    disabled
                    value={profile.role === 'kadiv' ? `Kadiv ${profile.division}` : profile.division}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-100 text-slate-500 font-bold"
                  />
                </div>
              </div>

              {/* No WhatsApp / HP */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Nomor WhatsApp Aktif
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>
              </div>

              {/* Program Studi / Fakultas */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Program Studi & Fakultas
                </label>
                <div className="relative">
                  <GraduationCap className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={editStudyProgram}
                    onChange={(e) => setEditStudyProgram(e.target.value)}
                    placeholder="Contoh: Teknik Informatika - FT UNMA"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>
              </div>

              {/* Bio / Motto */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Bio / Motto Singkat
                </label>
                <textarea
                  rows={2}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Tuliskan komitmen atau motto Anda di GenBI..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 resize-none"
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/25 transition cursor-pointer disabled:opacity-70"
                >
                  {isSavingProfile ? 'Menyimpan...' : 'Simpan Profil'}
                </button>
              </div>
            </form>

            {/* Bagian Ubah Password / PIN Mandiri */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                  <span>Keamanan Akun (Password / PIN)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswordForm(!showPasswordForm)}
                  className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  {showPasswordForm ? 'Sembunyikan' : 'Ganti Password'}
                </button>
              </div>

              {showPasswordForm && (
                <form onSubmit={handleUpdatePassword} className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 animate-in fade-in">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">
                      PIN / Password Saat Ini
                    </label>
                    <input
                      type="password"
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                      placeholder="Masukkan PIN saat ini (default: genbi123)..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 font-medium"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">
                      PIN / Password Baru (Min. 4 Karakter)
                    </label>
                    <div className="relative">
                      <input
                        type={showPasswordText ? 'text' : 'password'}
                        required
                        minLength={4}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Masukkan PIN baru..."
                        className="w-full px-3 py-2 pr-9 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswordText(!showPasswordText)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showPasswordText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">
                      Ulangi PIN Baru
                    </label>
                    <input
                      type={showPasswordText ? 'text' : 'password'}
                      required
                      minLength={4}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Konfirmasi PIN baru..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 font-medium"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isUpdatingPassword}
                    className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition cursor-pointer disabled:opacity-60"
                  >
                    {isUpdatingPassword ? 'Memperbarui...' : 'Simpan PIN Baru'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hidden File Input untuk Unggah Foto Profil Anggota */}
      <input
        ref={avatarFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarFileChange}
      />

    </div>
  );
};

export default DashboardPage;
