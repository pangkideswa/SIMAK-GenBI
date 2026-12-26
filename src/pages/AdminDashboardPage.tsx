import { identityFilter } from '../lib/identityFilter';
import React, { useState, useEffect, useRef } from 'react';
import {
  LogOut,
  Calendar,
  Plus,
  QrCode,
  Users,
  CheckCircle,
  ExternalLink,
  X,
  Clock,
  Shield,
  Search,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  CalendarDays,
  UserCheck,
  Maximize2,
  Minimize2,
  Filter,
  UserPlus,
  Crown,
  Trash2,
  FileSpreadsheet,
  UploadCloud,
  XCircle,
  MapPin,
  Pencil,
  Share2,
  Printer,
  Bell,
  Award,
  AlertCircle,
  Info,
  CheckCircle2,
  Camera,
  RefreshCw,
  ImagePlus,
  Phone,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { supabase } from '../lib/supabase';
import { DEFAULT_ROSTER_60, DEFAULT_SEEDED_ATTENDANCES_60, DEFAULT_EVALUATIONS_60, computeEvaluationPredicate } from '../lib/defaultRoster';
import { compareEvaluationRanking, evaluationRank } from '../lib/evaluationRules';
import { syncMemberUpdate, normalizeStudentId } from '../lib/memberSync';
import { formatDateTimeWIB, toDatetimeLocalWIB } from '../lib/dateUtils';
import { getPointSettings, syncPointSettingsFromCloud } from '../lib/pointSettings';
import {
  computeEvaluationTotals,
  filterEvaluationEvents,
} from '../lib/evaluationCalc';
import { WibDateTimePicker } from '../components/WibDateTimePicker';
import { MemberReportModal } from '../components/MemberReportModal';
import { AttendanceSheetModal } from '../components/AttendanceSheetModal';
import { MubesAwardsManager } from '../components/MubesAwardsManager';
import { recordAuditLog } from '../lib/auditLog';
import {
  resolveUserJabatan,
  getMasterJabatanList,
  getMasterDivisions,
  MasterJabatan,
} from '../lib/roleMaster';
import {
  isPushNotificationEnabled,
  requestNotificationPermission,
  sendWebNotification,
  notifySessionOpened,
} from '../lib/notificationService';
import {
  saveOrUpdateEvent,
  deleteEventPermanently,
  deleteAttendanceRecord,
  filterDeletedAttendances,
  filterDeletedEvents,
  syncTombstonesFromCloud,
  toggleEventLock,
} from '../lib/eventSync';
import { fetchEventsCloud, fetchEvaluationsCloud, saveEvaluationCloud, initMeshSync } from '../lib/meshSync';
import { getAcademicPeriods, AcademicPeriod } from '../lib/periodSync';
import { Footer } from '../components/Footer';
import { MobileBottomNav } from '../components/MobileBottomNav';
import { PaginationControls } from '../components/PaginationControls';
import {
  getLeaderboardPublishState,
  setLeaderboardPublishState,
  LeaderboardPublishState,
} from '../lib/leaderboardPublish';
import {
  recordUnifiedAttendance,
  recordBphDirectIzin,
  recordBphKeaktifanBonus,
  applyEvaluationsOverrides,
  sanitizeMemberIdentity,
  resolveAvatarUrl,
  approveAttendanceSync,
  isSuperAdminAccount,
  purgeSuperAdminFromCache,
} from '../lib/attendanceSync';
import type { Event as EventType, MemberEvaluation, EventCategory, Division, Role, EvaluationPredicate } from '../types/database';

interface AdminDashboardPageProps {
  user: {
    id: string;
    npm: string;
    nim?: string;
    fullName: string;
    division: string;
    role: Role;
  };
  onLogout: () => void;
  onSwitchToMemberView?: () => void;
}

interface PendingAttendance {
  id: string;
  user_id: string;
  event_id: string;
  status: string;
  proof_url: string | null;
  verified: boolean;
  scanned_at: string;
  member_name: string;
  member_npm: string;
  member_nim?: string;
  member_division?: string;
  event_title: string;
  user_lat?: number | null;
  user_lng?: number | null;
  isDelegasi?: boolean;
  delegasiData?: {
    isDelegasi?: boolean;
    title?: string;
    city?: string;
    note?: string;
    photoUrl?: string;
    lat?: number | null;
    lng?: number | null;
    submittedAt?: string;
  } | null;
}

interface EventParticipant {
  id: string;
  user_id: string;
  status: 'hadir' | 'izin' | 'sakit' | 'alfa' | 'delegasi';
  verified: boolean;
  scanned_at: string;
  full_name: string;
  npm: string;
  nim?: string;
  division: string;
  proof_url?: string | null;
}

const ALL_DIVISIONS: (Division | 'Semua')[] = [
  'Semua',
  'Belum Ada Divisi',
  'Publikasi dan Sosialisasi',
  'Lingkungan Hidup',
  'Pendidikan',
  'Pengabdian Masyarakat',
  'Kewirausahaan',
  'BPH',
];

const AGENDA_PAGE_SIZE = 5;
const MEMBER_PAGE_SIZE = 10;
const VERIFICATION_PAGE_SIZE = 10;

const LEGACY_DUMMY_EVENT_IDS = new Set([
  'e1111111-1111-1111-1111-111111111111',
  'e2222222-2222-2222-2222-222222222222',
  'e3333333-3333-3333-3333-333333333333',
  'e4444444-4444-4444-4444-444444444444',
]);

const extractAttendanceNote = (proofUrl?: string | null): string => {
  if (!proofUrl) return '';
  const raw = String(proofUrl).trim();
  if (!raw) return '';
  if (raw.startsWith('{')) {
    try {
      const meta = JSON.parse(raw);
      if (meta?.note) return String(meta.note);
      if (meta?.isDelegasi) return [meta.title, meta.city].filter(Boolean).join(' • ');
      return '';
    } catch {
      return '';
    }
  }
  if (/^https?:\/\//i.test(raw)) return '';
  return raw;
};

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

const DEFAULT_SAMPLE_WHITELIST: Array<{
  npm: string;
  nim?: string;
  full_name: string;
  division: Division;
  role: Role;
  jabatan?: string;
  study_program?: string;
  semester?: number;
  gender?: 'L' | 'P';
  penerimaan?: number;
  is_claimed: boolean;
  created_at: string;
}> = DEFAULT_ROSTER_60.map((m) => ({
  npm: m.npm,
  nim: m.nim,
  full_name: m.full_name,
  division: m.division,
  role: m.role,
  jabatan: m.jabatan,
  study_program: m.study_program,
  semester: m.semester,
  gender: m.gender,
  penerimaan: m.penerimaan,
  is_claimed: m.is_claimed,
  created_at: new Date().toISOString(),
}));

const DEFAULT_SAMPLE_PENDING_IZIN: PendingAttendance[] = [
  {
    id: 'demo-pending-1',
    user_id: 'sample-6',
    event_id: 'sample-evt-1',
    status: 'izin',
    proof_url: 'Surat Keterangan Sakit & Resep Dokter Puskesmas',
    verified: false,
    scanned_at: new Date().toISOString(),
    member_name: 'Rizky Ramadhan',
    member_npm: '2214100052',
    member_nim: '2214100052',
    event_title: 'Sosialisasi Cinta Bangga Paham (CBP) Rupiah ke SMA Majalengka',
  },
];

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  user,
  onLogout,
  onSwitchToMemberView,
}) => {
  const isKadiv = user.role === 'kadiv';
  const roleBadgeLabel = isKadiv ? 'KADIV' : 'BPH';
  const roleSubLabel = isKadiv ? `Kepala Divisi ${user.division}` : 'BPH Komisariat';
  const [activeTab, setActiveTab] = useState<'events' | 'verification' | 'leaderboard' | 'whitelist' | 'mubes-awards'>(
    isKadiv ? 'verification' : 'events'
  );

  // Floating Toast Notification State
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' | 'warning' } | null>(null);

  const showToast = (message: string, type: 'success' | 'info' | 'error' | 'warning' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Periode Kepengurusan Dinamis (Tersinkronisasi dengan Super Admin)
  const initialPeriods = getAcademicPeriods();
  const [academicPeriods, setAcademicPeriods] = useState<AcademicPeriod[]>(initialPeriods);
  const activePeriodObj = initialPeriods.find((p) => p.isActive) || initialPeriods[0];
  const [selectedSemester, setSelectedSemester] = useState<string>(
    activePeriodObj ? activePeriodObj.name : '2026/2027 Ganjil'
  );

  // Status Kehadiran Mandiri BPH
  const [bphAttendedEventIds, setBphAttendedEventIds] = useState<string[]>([]);
  const [isSubmittingBphAtt, setIsSubmittingBphAtt] = useState(false);
  const [isPushEnabled, setIsPushEnabled] = useState(isPushNotificationEnabled());

  // Status Publikasi Leaderboard ke Anggota (BPH Control)
  const [leaderboardPublish, setLeaderboardPublish] = useState<LeaderboardPublishState>(() =>
    getLeaderboardPublishState()
  );
  const [isTogglingPublish, setIsTogglingPublish] = useState(false);

  const handleToggleLeaderboardPublish = async () => {
    setIsTogglingPublish(true);
    try {
      const next = !leaderboardPublish.isPublished;
      const updated = await setLeaderboardPublishState(next, user.fullName || 'BPH GenBI UNMA');
      setLeaderboardPublish(updated);
      showToast(
        next
          ? 'Sukses! Leaderboard keaktifan resmi DITERBITKAN ke seluruh akun anggota.'
          : 'Leaderboard keaktifan kini DIRAHSIAKAN (Draft) dari akun anggota.',
        next ? 'success' : 'info'
      );
    } catch {
      showToast('Gagal mengubah status publikasi leaderboard.', 'error');
    } finally {
      setIsTogglingPublish(false);
    }
  };

  // Events State
  const [events, setEvents] = useState<EventType[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [isProjectorMode, setIsProjectorMode] = useState(false);
  const [activeQrEvent, setActiveQrEvent] = useState<EventType | null>(null);
  const [qrModalMode, setQrModalMode] = useState<'display' | 'scan-id'>('display');
  const [bphCameraFacing, setBphCameraFacing] = useState<'environment' | 'user'>('environment');
  const [bphScannerActive, setBphScannerActive] = useState(false);
  const [isScanningBphImage, setIsScanningBphImage] = useState(false);
  const [bphScanResult, setBphScanResult] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const bphScannerRef = useRef<Html5Qrcode | null>(null);
  const bphQrImageInputRef = useRef<HTMLInputElement | null>(null);
  const isProcessingBphScanRef = useRef<boolean>(false);
  const lastBphScanRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const scannedMemberEventsRef = useRef<Set<string>>(new Set());
  const processBphScanLatestRef = useRef<(rawDecoded: string) => void>(() => {});

  // Modal Tambah Nilai Keaktifan oleh BPH (Grup WA / Kontribusi / Inisiatif)
  const [showBonusPointsModal, setShowBonusPointsModal] = useState(false);
  const [bonusTargetMember, setBonusTargetMember] = useState<MemberEvaluation | null>(null);
  const [bonusCategory, setBonusCategory] = useState('Komunikasi Grup WA');
  const [bonusPoints, setBonusPoints] = useState<number>(10);
  const [bonusNote, setBonusNote] = useState('');
  const [isSavingBonus, setIsSavingBonus] = useState(false);

  const handleSubmitBonusPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bonusTargetMember) return;
    setIsSavingBonus(true);
    try {
      await recordBphKeaktifanBonus({
        userId: bonusTargetMember.user_id,
        npm: bonusTargetMember.npm || bonusTargetMember.nim || '',
        fullName: bonusTargetMember.full_name,
        division: bonusTargetMember.division,
        role: bonusTargetMember.role || 'member',
        category: bonusCategory,
        points: Number(bonusPoints || 0),
        note: bonusNote,
      });
      showToast(
        `Nilai keaktifan ${bonusTargetMember.full_name} berhasil diperbarui (${bonusPoints >= 0 ? '+' : ''}${bonusPoints} Poin).`,
        'success'
      );
      setShowBonusPointsModal(false);
      setBonusTargetMember(null);
      loadAdminData();
    } catch {
      showToast('Gagal menyimpan penilaian keaktifan.', 'error');
    } finally {
      setIsSavingBonus(false);
    }
  };

  // Form Buat Event Baru
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<EventCategory>('Proker');
  const [newDate, setNewDate] = useState('');
  const [newPoints, setNewPoints] = useState(() => getPointSettings().defaultEventPoints);
  const [newToken, setNewToken] = useState('');
  const [newLocation, setNewLocation] = useState('Kampus Universitas Majalengka');
  const [requireLocation, setRequireLocation] = useState(false);
  const [targetRadius, setTargetRadius] = useState(250);
  const [isSubmittingEvent, setIsSubmittingEvent] = useState(false);

  // Edit Event State
  const [showEditEventModal, setShowEditEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventType | null>(null);
  const [editEventTitle, setEditEventTitle] = useState('');
  const [editEventCategory, setEditEventCategory] = useState<EventCategory>('Proker');
  const [editEventDate, setEditEventDate] = useState('');
  const [editEventPoints, setEditEventPoints] = useState(15);
  const [editEventToken, setEditEventToken] = useState('');
  const [editEventLocation, setEditEventLocation] = useState('Kampus Universitas Majalengka');
  const [editEventRequireLocation, setEditEventRequireLocation] = useState(false);
  const [editEventRadius, setEditEventRadius] = useState(250);
  const [isUpdatingEvent, setIsUpdatingEvent] = useState(false);

  // Modal Tolak Izin State
  const [rejectAttendanceId, setRejectAttendanceId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [isSubmittingRejection, setIsSubmittingRejection] = useState(false);

  // Detail Peserta Modal State & Presensi Manual
  const [selectedEventForParticipants, setSelectedEventForParticipants] = useState<EventType | null>(null);
  const [participants, setParticipants] = useState<EventParticipant[]>([]);
  const [isLoadingParticipants, setIsLoadingParticipants] = useState(false);
  const [showManualAttendanceModal, setShowManualAttendanceModal] = useState(false);
  const [manualMemberNpm, setManualMemberNpm] = useState('');
  const [isSubmittingManualAtt, setIsSubmittingManualAtt] = useState(false);

  // Modal Dispensasi Izin Langsung oleh BPH
  const [showDirectIzinModal, setShowDirectIzinModal] = useState(false);
  const [directIzinEventId, setDirectIzinEventId] = useState('');
  const [directIzinMemberId, setDirectIzinMemberId] = useState('');
  const [directIzinMemberSearch, setDirectIzinMemberSearch] = useState('');
  const [directIzinStatus, setDirectIzinStatus] = useState<'izin' | 'sakit'>('izin');
  const [directIzinNote, setDirectIzinNote] = useState('');
  const [isSubmittingDirectIzin, setIsSubmittingDirectIzin] = useState(false);

  // Verifikasi Izin & Rekap State
  const [pendingIzin, setPendingIzin] = useState<PendingAttendance[]>([]);
  const [evaluations, setEvaluations] = useState<MemberEvaluation[]>([]);
  const [searchMember, setSearchMember] = useState('');
  const [selectedDivisionFilter, setSelectedDivisionFilter] = useState<string>('Semua');
  const [agendaPage, setAgendaPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);
  const [rekapPage, setRekapPage] = useState(1);
  const [leaderboardPage, setLeaderboardPage] = useState(1);
  const [whitelistPage, setWhitelistPage] = useState(1);
  const [selectedReportMember, setSelectedReportMember] = useState<MemberEvaluation | null>(null);
  const canPrintMemberReport = user.role === 'admin' || user.role === 'superadmin';
  const openMemberReport = (member: MemberEvaluation) => {
    if (canPrintMemberReport) setSelectedReportMember(member);
  };
  const [selectedEventForPrintAttendance, setSelectedEventForPrintAttendance] = useState<{
    event: any;
    participants: any[];
  } | null>(null);

  // Whitelist SK Anggota State
  const [whitelistMembers, setWhitelistMembers] = useState<Array<{
    npm: string;
    nim?: string;
    full_name: string;
    division: Division;
    role: Role;
    jabatan?: string;
    is_claimed: boolean;
    created_at: string;
  }>>([]);
  const [isLoadingWhitelist, setIsLoadingWhitelist] = useState(false);
  const [showAddWhitelistModal, setShowAddWhitelistModal] = useState(false);
  const [whiteNpm, setWhiteNpm] = useState('');
  const [whiteFullName, setWhiteFullName] = useState('');
  const [whiteDivision, setWhiteDivision] = useState<string>('Publikasi dan Sosialisasi');
  const [whiteRole, setWhiteRole] = useState<Role>('member');
  const [whiteJabatan, setWhiteJabatan] = useState<string>('Anggota');
  const [whiteStudyProgram, setWhiteStudyProgram] = useState<string>('');
  const [whiteSemester, setWhiteSemester] = useState<number>(5);
  const [whiteGender, setWhiteGender] = useState<'L' | 'P'>('L');
  const [whitePenerimaan, setWhitePenerimaan] = useState<number>(1);
  const [isSavingWhitelist, setIsSavingWhitelist] = useState(false);

  // Master Jabatan & Divisi State
  const [masterJabatanList, setMasterJabatanList] = useState<MasterJabatan[]>(getMasterJabatanList());
  const [masterDivisionsList, setMasterDivisionsList] = useState<string[]>(getMasterDivisions());

  // Edit Whitelist Member State
  const [showEditWhitelistModal, setShowEditWhitelistModal] = useState(false);
  const [editingWhitelist, setEditingWhitelist] = useState<{
    npm: string;
    nim?: string;
    full_name: string;
    division: Division;
    role: Role;
    jabatan?: string;
    study_program?: string;
    semester?: number;
    gender?: 'L' | 'P';
    penerimaan?: number;
    is_claimed: boolean;
  } | null>(null);
  const [editWhiteFullName, setEditWhiteFullName] = useState('');
  const [editWhiteDivision, setEditWhiteDivision] = useState<string>('Publikasi dan Sosialisasi');
  const [editWhiteRole, setEditWhiteRole] = useState<Role>('member');
  const [editWhiteJabatan, setEditWhiteJabatan] = useState<string>('Anggota');
  const [editWhiteStudyProgram, setEditWhiteStudyProgram] = useState<string>('');
  const [editWhiteSemester, setEditWhiteSemester] = useState<number>(5);
  const [editWhiteGender, setEditWhiteGender] = useState<'L' | 'P'>('L');
  const [editWhitePenerimaan, setEditWhitePenerimaan] = useState<number>(1);
  const [isUpdatingWhitelist, setIsUpdatingWhitelist] = useState(false);

  // Fetch Data Awal Asli Supabase & Cloud Mesh
  const loadAdminData = async () => {
    try {
      await syncTombstonesFromCloud();
      // 1. Ambil Events Asli dengan Overrides Lokal & Cloud Sync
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

      const baseEvents = (eventData && eventData.length > 0)
        ? eventData
        : (cloudEvents && cloudEvents.length > 0)
        ? cloudEvents
        : DEFAULT_SAMPLE_EVENTS;

      const mergedEvents = baseEvents.map((ev: any) => {
        const ov = eventOverrides[ev.id];
        return ov ? { ...ev, ...ov } : ev;
      });

      const sameEvent = (a: any, b: any) =>
        a.id === b.id ||
        (a.qr_token && b.qr_token && String(a.qr_token).toUpperCase() === String(b.qr_token).toUpperCase()) ||
        (a.title && b.title && String(a.title).trim().toLowerCase() === String(b.title).trim().toLowerCase());

      if (cloudEvents && cloudEvents.length > 0) {
        for (const ce of cloudEvents) {
          if (!mergedEvents.some((e: any) => sameEvent(e, ce))) {
            mergedEvents.unshift(ce);
          }
        }
      }

      // Masukkan juga event yang dibuat lokal jika belum ada di database
      for (const [ovId, ovEv] of Object.entries(eventOverrides)) {
        if (!mergedEvents.some((e: any) => e.id === ovId || sameEvent(e, ovEv))) {
          mergedEvents.unshift(ovEv);
        }
      }
      const validEvents = mergedEvents
        .filter((ev: any) => {
          if (ev.category === 'mubes-system' || LEGACY_DUMMY_EVENT_IDS.has(ev.id)) return false;
          // Hapus event dummy GENPEKA lama (+15 poin / token GENBI-ZCZRB9) agar diganti data asli Excel Genpeka Vol 2 Tajur
          if (ev.qr_token === 'GENBI-ZCZRB9') return false;
          if (String(ev.title || '').trim().toUpperCase() === 'GENPEKA' && Number(ev.points || 0) < 50) return false;
          return true;
        })
        .map(normalizeBphEvent);
      for (const bphEv of DEFAULT_SAMPLE_EVENTS) {
        if (!validEvents.some((e: any) => sameEvent(e, bphEv))) {
          validEvents.push(bphEv);
        }
      }
      const finalActiveEvents = filterEvaluationEvents(
        filterDeletedEvents(validEvents as EventType[])
      );
      setEvents(finalActiveEvents);

      // 2. Ambil Rekap Keaktifan Seluruh Anggota (Terpadu Supabase + Overrides Permanen + Cloud API)
      // Sinkronkan juga authorized_members dari Supabase agar perubahan divisi/jabatan lintas perangkat selalu menang atas cache lokal
      try {
        const { data: cloudAuthMembers, error: cloudAuthErr } = await (supabase.from('authorized_members') as any).select('*');
        if (!cloudAuthErr && cloudAuthMembers && cloudAuthMembers.length > 0) {
          const rawWl = localStorage.getItem('simak_whitelist_overrides');
          const wlOverrides = rawWl ? JSON.parse(rawWl) : {};
          for (const am of cloudAuthMembers) {
            const cleanAmId = normalizeStudentId(am.npm || am.nim);
            if (!cleanAmId) continue;
            wlOverrides[cleanAmId] = {
              ...(wlOverrides[cleanAmId] || {}),
              full_name: am.full_name || wlOverrides[cleanAmId]?.full_name,
              division: am.division || wlOverrides[cleanAmId]?.division,
              role: am.role || wlOverrides[cleanAmId]?.role,
              ...(am.jabatan ? { jabatan: am.jabatan } : {}),
              ...(am.study_program ? { study_program: am.study_program } : {}),
              ...(am.semester ? { semester: am.semester } : {}),
              ...(am.gender ? { gender: am.gender } : {}),
              ...(am.penerimaan ? { penerimaan: am.penerimaan } : {}),
            };
          }
          localStorage.setItem('simak_whitelist_overrides', JSON.stringify(wlOverrides));
        }
      } catch {}

      const cloudEvals = await fetchEvaluationsCloud();
      const { data: evalData } = await supabase
        .from('member_evaluations')
        .select('*')
        .order('total_points', { ascending: false });

      const officialNpmSet = new Set(DEFAULT_ROSTER_60.map((m) => m.npm));
      const evalMap = new Map<string, MemberEvaluation>();
      for (const item of DEFAULT_SAMPLE_LEADERBOARD) {
        const key = normalizeStudentId(item.npm || item.nim) || item.user_id;
        if (key) evalMap.set(key, item);
      }
      if (cloudEvals && cloudEvals.length > 0) {
        for (const item of cloudEvals as MemberEvaluation[]) {
          const key = normalizeStudentId(item.npm || item.nim) || item.user_id;
          if (key && officialNpmSet.has(key)) {
            const prev = evalMap.get(key);
            if (prev) {
              evalMap.set(key, {
                ...prev,
                total_points: item.total_points ?? prev.total_points,
                attendance_percentage: item.attendance_percentage ?? prev.attendance_percentage,
                predicate: item.predicate || prev.predicate,
                avatar_url: item.avatar_url || prev.avatar_url,
              });
            }
          }
        }
      }
      if (evalData && evalData.length > 0) {
        for (const item of evalData as MemberEvaluation[]) {
          const key = normalizeStudentId(item.npm || item.nim) || item.user_id;
          if (!key || !evalMap.has(key)) continue;
          const prev = evalMap.get(key)!;
          // Pertahankan user_id, role, division, jabatan resmi jika database lama masih menyimpan identitas pra-revisi
          evalMap.set(key, {
            ...prev,
            total_points: item.total_points ?? prev.total_points,
            attendance_percentage: item.attendance_percentage ?? prev.attendance_percentage,
            predicate: item.predicate || prev.predicate,
            avatar_url: item.avatar_url || prev.avatar_url,
          });
        }
      }
      const baseEvals = Array.from(evalMap.values());

      // Rekonsiliasi Poin, Hadir, Izin, Alfa & Persentase Kehadiran seluruh user terhadap agenda aktif & catatan presensi nyata
      let localAllAtt: any[] = [];
      try {
        const rawAll = localStorage.getItem('simak_all_attendances');
        if (rawAll) localAllAtt = filterDeletedAttendances(JSON.parse(rawAll));
      } catch {}

      try {
        const { data: supaAtts } = await supabase
          .from('attendances')
          .select('id, user_id, event_id, status, verified, scanned_at');
        await syncPointSettingsFromCloud();
        if (supaAtts && supaAtts.length > 0) {
          for (const sa of supaAtts as any[]) {
            if (LEGACY_DUMMY_EVENT_IDS.has(sa.event_id)) continue;
            if (!localAllAtt.some((la) => la.id === sa.id || (la.user_id === sa.user_id && la.event_id === sa.event_id))) {
              localAllAtt.push(sa);
            }
          }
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
      localAllAtt = filterDeletedAttendances(localAllAtt);

      const phoneMap = new Map<string, string>();
      try {
        const { data: profPhones } = await supabase
          .from('profiles')
          .select('id, npm, nim, phone');
        if (profPhones && profPhones.length > 0) {
          for (const p of profPhones as any[]) {
            if (!p.phone) continue;
            if (p.id) phoneMap.set(p.id, String(p.phone));
            const pNpm = normalizeStudentId(p.npm || p.nim);
            if (pNpm) phoneMap.set(pNpm, String(p.phone));
          }
        }
      } catch {}

      const resolveMemberPhone = (m: any, cleanNpm: string): string | null => {
        const fromDb = phoneMap.get(m.user_id) || (cleanNpm ? phoneMap.get(cleanNpm) : null);
        if (fromDb) return fromDb;
        try {
          const byId = m.user_id ? localStorage.getItem('simak_profile_extra_' + m.user_id) : null;
          if (byId) {
            const parsed = JSON.parse(byId);
            if (parsed?.phone) return String(parsed.phone);
          }
          if (cleanNpm) {
            const byNpm = localStorage.getItem('simak_profile_extra_' + cleanNpm);
            if (byNpm) {
              const parsed = JSON.parse(byNpm);
              if (parsed?.phone) return String(parsed.phone);
            }
          }
        } catch {}
        return m.phone || null;
      };

      const reconciledEvals = applyEvaluationsOverrides(baseEvals)
        .filter((m) => !isSuperAdminAccount(m))
        .map((rawM) => {
          const m = sanitizeMemberIdentity(rawM);
          const cleanNpm = normalizeStudentId(m.npm || m.nim);
          const resolvedPhone = resolveMemberPhone(m, cleanNpm);
          const allUserAtts = localAllAtt.filter(
            (a) =>
              a.user_id === m.user_id ||
              (cleanNpm && normalizeStudentId(a.npm || a.nim || a.member_npm) === cleanNpm)
          );
          const totals = computeEvaluationTotals(
            finalActiveEvents,
            allUserAtts,
            getPointSettings()
          );
          return {
            ...m,
            phone: resolvedPhone,
            ...totals,
          };
        })
        .sort(compareEvaluationRanking);

      setEvaluations(reconciledEvals);

      // 3. Ambil Pengajuan Izin & Delegasi Menunggu Verifikasi
      const { data: attData, error: attError } = await supabase
        .from('attendances')
        .select('id, user_id, event_id, status, proof_url, verified, scanned_at, user_lat, user_lng')
        .in('status', ['izin', 'delegasi'])
        .eq('verified', false);

      let enrichedPending: PendingAttendance[] = [];

      if (attData && attData.length > 0) {
        const userIds = [...new Set(attData.map((a: any) => a.user_id))];
        const eventIds = [...new Set(attData.map((a: any) => a.event_id))];

        const { data: profilesData } = await supabase
          .from('profiles')
          .select('id, full_name, npm, nim, division')
          .in('id', userIds);

        const { data: eventsTitleData } = await supabase
          .from('events')
          .select('id, title')
          .in('id', eventIds);

        const profMap = new Map((profilesData || []).map((p: any) => [p.id, p]));
        const evMap = new Map((eventsTitleData || []).map((e: any) => [e.id, e]));

        enrichedPending = attData.map((a: any) => {
          const prof: any = profMap.get(a.user_id);
          const ev: any = evMap.get(a.event_id);
          const identifier = prof?.npm || prof?.nim || '-';

          let isDelegasi = a.status === 'delegasi';
          let delegasiMeta: any = null;
          let finalProofUrl = a.proof_url;

          if (a.proof_url && typeof a.proof_url === 'string' && a.proof_url.startsWith('{')) {
            try {
              delegasiMeta = JSON.parse(a.proof_url);
              if (delegasiMeta?.isDelegasi) {
                isDelegasi = true;
                finalProofUrl = delegasiMeta.photoUrl || finalProofUrl;
              }
            } catch {}
          }

          return sanitizeMemberIdentity({
            id: a.id,
            user_id: a.user_id,
            event_id: a.event_id,
            status: a.status,
            proof_url: finalProofUrl,
            verified: a.verified,
            scanned_at: a.scanned_at,
            member_name: prof?.full_name || 'Anggota GenBI',
            member_npm: identifier,
            member_nim: identifier,
            member_division: prof?.division,
            event_title: isDelegasi ? (delegasiMeta?.title || 'Tugas Delegasi Bank Indonesia') : (ev?.title || 'Agenda Kegiatan'),
            user_lat: a.user_lat || delegasiMeta?.lat,
            user_lng: a.user_lng || delegasiMeta?.lng,
            isDelegasi,
            delegasiData: delegasiMeta,
          });
        });
      }

      // Sinkronkan dengan simak_all_attendances:
      // Jika Supabase online (!attError) dan bukan mode demo, Supabase adalah sumber kebenaran lintas perangkat
      // sehingga ajuan izin lokal yang sudah dihapus/diverifikasi di perangkat lain otomatis dibersihkan.
      try {
        const localAllRaw = localStorage.getItem('simak_all_attendances');
        if (localAllRaw) {
          const localAll = JSON.parse(localAllRaw);
          if (!attError && !user.id.startsWith('demo-')) {
            const prunedAll = localAll.filter((p: any) => {
              if (p.status === 'izin' && !p.verified) {
                return enrichedPending.some(
                  (ep) =>
                    ep.id === p.id ||
                    (ep.user_id === p.user_id && ep.event_id === p.event_id)
                );
              }
              return true;
            });
            if (prunedAll.length !== localAll.length) {
              localStorage.setItem('simak_all_attendances', JSON.stringify(prunedAll));
            }
          }
          const localPending = localAll.filter((p: any) => {
            if (!attError && !user.id.startsWith('demo-') && p.status === 'izin') {
              return false;
            }
            return (
              (p.status === 'izin' || p.status === 'delegasi') &&
              !p.verified &&
              !enrichedPending.some(
                (ep) =>
                  ep.id === p.id ||
                  (ep.user_id === p.user_id && ep.event_id === p.event_id)
              )
            );
          });

          // Pulihkan juga pengajuan delegasi yang masih ada di simak_attendances_* jika sempat ter-prune dari simak_all_attendances
          try {
            const existingAllIds = new Set(localAll.map((x: any) => x.id));
            const restoredItems: any[] = [];
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (!k || !k.startsWith('simak_attendances_')) continue;
              const rawUserAtt = localStorage.getItem(k);
              if (!rawUserAtt) continue;
              const userAtts = JSON.parse(rawUserAtt);
              if (!Array.isArray(userAtts)) continue;
              const ownerId = k.replace('simak_attendances_', '');
              const ownerEval = reconciledEvals.find((e) => e.user_id === ownerId);
              for (const ua of userAtts) {
                if (ua.status === 'delegasi' && !ua.verified && !existingAllIds.has(ua.id)) {
                  const restored = {
                    ...ua,
                    user_id: ua.user_id || ownerId,
                    full_name: ua.full_name || ownerEval?.full_name || 'Anggota GenBI',
                    npm: ua.npm || ua.nim || ownerEval?.npm || '-',
                    nim: ua.nim || ua.npm || ownerEval?.nim || '-',
                  };
                  restoredItems.push(restored);
                  localPending.push(restored);
                  existingAllIds.add(ua.id);
                }
              }
            }
            if (restoredItems.length > 0) {
              localStorage.setItem('simak_all_attendances', JSON.stringify([...restoredItems, ...localAll]));
            }
          } catch {}

          for (const lp of localPending) {
            let isDelegasi = lp.status === 'delegasi';
            let delegasiMeta: any = null;
            let finalProofUrl = lp.proof_url;

            if (lp.proof_url && typeof lp.proof_url === 'string' && lp.proof_url.startsWith('{')) {
              try {
                delegasiMeta = JSON.parse(lp.proof_url);
                if (delegasiMeta?.isDelegasi) {
                  isDelegasi = true;
                  finalProofUrl = delegasiMeta.photoUrl || finalProofUrl;
                }
              } catch {}
            }

            enrichedPending.unshift({
              id: lp.id,
              user_id: lp.user_id,
              event_id: lp.event_id,
              status: lp.status,
              proof_url: finalProofUrl,
              verified: false,
              scanned_at: lp.scanned_at || new Date().toISOString(),
              member_name: lp.full_name || 'Anggota GenBI',
              member_npm: lp.npm || lp.nim || '-',
              member_nim: lp.npm || lp.nim || '-',
              event_title: isDelegasi ? (delegasiMeta?.title || 'Tugas Delegasi Bank Indonesia') : (lp.event_title || 'Agenda Kegiatan'),
              user_lat: lp.user_lat || delegasiMeta?.lat,
              user_lng: lp.user_lng || delegasiMeta?.lng,
              isDelegasi,
              delegasiData: delegasiMeta,
            });
          }
        }
      } catch {}

      const finalPending = filterDeletedAttendances(enrichedPending).filter(
        (item: PendingAttendance) => !isKadiv || item.member_division === user.division
      );
      if (finalPending.length > 0) {
        setPendingIzin(finalPending);
      } else if (user.id.startsWith('demo-')) {
        setPendingIzin(filterDeletedAttendances(DEFAULT_SAMPLE_PENDING_IZIN));
      } else {
        setPendingIzin([]);
      }

      // 4. Deteksi Agenda yang Sudah Dihadiri oleh BPH yang Sedang Login (Sinkron Lintas Desktop & Mobile)
      try {
        const cleanUserNpm = normalizeStudentId(user.npm || user.nim || '');
        let bphAttList: string[] = [];

        // A. Ambil langsung dari Supabase Database (Kunci sinkronisasi lintas perangkat Desktop & HP)
        try {
          const { data: dbAtt } = await supabase
            .from('attendances')
            .select('event_id')
            .eq('user_id', user.id)
            .eq('status', 'hadir');

          if (dbAtt && dbAtt.length > 0) {
            bphAttList.push(...dbAtt.map((a: any) => a.event_id));
          }

          // Cek juga jika ada ID profil lain yang memiliki NPM sama
          if (cleanUserNpm) {
            const { data: profileIds } = await supabase
              .from('profiles')
              .select('id')
              .or(identityFilter(['npm', cleanUserNpm], ['nim', cleanUserNpm]));
            
            if (profileIds && profileIds.length > 0) {
              const ids = profileIds.map((p: any) => p.id);
              const { data: npmAtt } = await supabase
                .from('attendances')
                .select('event_id')
                .in('user_id', ids)
                .eq('status', 'hadir');
              if (npmAtt && npmAtt.length > 0) {
                bphAttList.push(...npmAtt.map((a: any) => a.event_id));
              }
            }
          }
        } catch (dbErr) {
          console.warn('Gagal membaca presensi BPH dari Supabase:', dbErr);
        }

        // B. Cek dari LocalStorage, localAllAtt, & data resmi Excel (resolusi by ID maupun Judul Agenda)
        const effectiveBphNpm = cleanUserNpm;
        const pushMatchedEventIds = (evId?: string, evTitle?: string) => {
          if (evId) bphAttList.push(evId);
          const cleanTitle = String(evTitle || '').trim().toLowerCase();
          for (const activeEv of finalActiveEvents) {
            if (
              (evId && activeEv.id === evId) ||
              (cleanTitle && activeEv.title.trim().toLowerCase() === cleanTitle)
            ) {
              bphAttList.push(activeEv.id);
            }
          }
        };

        for (const a of localAllAtt) {
          const itemNpm = normalizeStudentId(a.npm || a.nim || a.member_npm);
          if (
            (a.user_id === user.id || (effectiveBphNpm && itemNpm === effectiveBphNpm)) &&
            (a.status === 'hadir' || a.status === 'delegasi') &&
            a.verified !== false
          ) {
            pushMatchedEventIds(a.event_id, a.event_title);
          }
        }

        const rawPersonal = localStorage.getItem(`simak_attendances_${user.id}`);
        if (rawPersonal) {
          const personal = filterDeletedAttendances(JSON.parse(rawPersonal) as any[]);
          for (const a of personal) {
            if ((a.status === 'hadir' || a.status === 'delegasi') && a.verified !== false) {
              pushMatchedEventIds(a.event_id, a.event_title);
            }
          }
        }

        const seededBphFiltered = filterDeletedAttendances(
          DEFAULT_SEEDED_ATTENDANCES_60.filter(
            (sa) =>
              (sa.user_id === user.id || (effectiveBphNpm && sa.npm === effectiveBphNpm)) &&
              (sa.status === 'hadir' || sa.status === 'delegasi')
          )
        );
        for (const sa of seededBphFiltered) {
          pushMatchedEventIds(sa.event_id, sa.event_title);
        }

        setBphAttendedEventIds(Array.from(new Set(bphAttList)));
      } catch {}
    } catch {
      let fallbackOverrides: Record<string, any> = {};
      try {
        const raw = localStorage.getItem('simak_events_overrides');
        if (raw) fallbackOverrides = JSON.parse(raw);
      } catch {}

      let cloudList: EventType[] | null = null;
      try {
        cloudList = await fetchEventsCloud();
      } catch {}

      const baseList = (cloudList && cloudList.length > 0) ? cloudList : DEFAULT_SAMPLE_EVENTS;
      const mergedFallback = baseList.map((ev: any) => {
        const ov = fallbackOverrides[ev.id];
        return ov ? { ...ev, ...ov } : ev;
      });
      const sameFallbackEv = (a: any, b: any) =>
        a.id === b.id ||
        (a.qr_token && b.qr_token && String(a.qr_token).toUpperCase() === String(b.qr_token).toUpperCase()) ||
        (a.title && b.title && String(a.title).trim().toLowerCase() === String(b.title).trim().toLowerCase());
      if (cloudList && cloudList.length > 0) {
        for (const ce of cloudList) {
          if (!mergedFallback.some((e: any) => sameFallbackEv(e, ce))) {
            mergedFallback.unshift(ce);
          }
        }
      }
      for (const [ovId, ovEv] of Object.entries(fallbackOverrides)) {
        if (!mergedFallback.some((e: any) => e.id === ovId || sameFallbackEv(e, ovEv))) {
          mergedFallback.unshift(ovEv);
        }
      }
      setEvents(filterDeletedEvents(mergedFallback as EventType[]));
      setEvaluations(applyEvaluationsOverrides(DEFAULT_SAMPLE_LEADERBOARD).filter((m) => !isSuperAdminAccount(m)));
      if (user.id.startsWith('demo-')) {
        setPendingIzin(filterDeletedAttendances(DEFAULT_SAMPLE_PENDING_IZIN));
      } else {
        setPendingIzin([]);
      }
    }
  };

  // Fetch Daftar Whitelist SK Resmi dengan Dukungan Overrides Lokal
  const loadWhitelistMembers = async () => {
    setIsLoadingWhitelist(true);
    try {
      if (localStorage.getItem('simak_whitelist_cleared_all') === 'true') {
        setWhitelistMembers([]);
        setIsLoadingWhitelist(false);
        return;
      }
    } catch {}
    try {
      let baseList: any[] = [];
      const { data, error } = await (supabase.from('authorized_members') as any)
        .select('*')
        .order('created_at', { ascending: false });

      const officialNpmSet = new Set(DEFAULT_ROSTER_60.map((m) => m.npm));
      const combinedMap = new Map<string, any>();
      for (const d of DEFAULT_SAMPLE_WHITELIST) {
        const studentId = normalizeStudentId(d.npm || d.nim);
        if (studentId) combinedMap.set(studentId, d);
      }

      const stripNullish = (obj: Record<string, any>) => {
        const clean: Record<string, any> = {};
        for (const [k, v] of Object.entries(obj)) {
          if (v !== null && v !== undefined && v !== '') clean[k] = v;
        }
        return clean;
      };

      if (!error && data && data.length > 0) {
        const toBackfill: any[] = [];
        for (const d of data) {
          const studentId = normalizeStudentId(d.npm || d.nim);
          if (!studentId || !officialNpmSet.has(studentId)) continue;
          const seedItem = combinedMap.get(studentId);
          combinedMap.set(studentId, {
            ...(seedItem || {}),
            ...stripNullish(d),
          });
          // Jika kolom baru di Supabase Cloud masih null, sinkronkan balik dari data resmi Excel ke Cloud
          if (seedItem && (!d.study_program || !d.semester || !d.gender || !d.penerimaan)) {
            toBackfill.push({
              npm: studentId,
              study_program: d.study_program || seedItem.study_program,
              semester: d.semester ?? seedItem.semester,
              gender: d.gender || seedItem.gender,
              penerimaan: d.penerimaan ?? seedItem.penerimaan,
            });
          }
        }
        if (toBackfill.length > 0 && navigator.onLine) {
          (supabase.from('authorized_members') as any)
            .upsert(toBackfill, { onConflict: 'npm' })
            .then(() => {})
            .catch(() => {});
        }
      }

      baseList = Array.from(combinedMap.values());

      let overrides: Record<string, any> = {};
      try {
        const raw = localStorage.getItem('simak_whitelist_overrides');
        if (raw) overrides = JSON.parse(raw);
      } catch {}

      // Jika Supabase authorized_members mengembalikan data cloud, jadikan cloud sebagai sumber kebenaran agar editan dari Laptop langsung muncul di HP
      const cloudNpmSet = new Set<string>();
      if (!error && data && data.length > 0) {
        for (const d of data) {
          const studentId = normalizeStudentId(d.npm || d.nim);
          if (!studentId) continue;
          cloudNpmSet.add(studentId);
          overrides[studentId] = {
            ...(overrides[studentId] || {}),
            full_name: d.full_name || overrides[studentId]?.full_name,
            division: d.division || overrides[studentId]?.division,
            role: d.role || overrides[studentId]?.role,
            ...(d.jabatan ? { jabatan: d.jabatan } : {}),
            ...(d.study_program ? { study_program: d.study_program } : {}),
            ...(d.semester ? { semester: d.semester } : {}),
            ...(d.gender ? { gender: d.gender } : {}),
            ...(d.penerimaan ? { penerimaan: d.penerimaan } : {}),
          };
        }
        try {
          localStorage.setItem('simak_whitelist_overrides', JSON.stringify(overrides));
        } catch {}
      }

      const merged = baseList.map((d: any) => {
        const studentId = normalizeStudentId(d.npm || d.nim);
        const ov = overrides[studentId];
        if (cloudNpmSet.has(studentId)) {
          return {
            ...ov,
            ...stripNullish(d),
            npm: studentId,
            nim: studentId,
          };
        }
        return {
          ...d,
          npm: studentId,
          nim: studentId,
          ...(ov ? ov : {}),
        };
      });

      setWhitelistMembers(
        merged
          .map((m: any) => sanitizeMemberIdentity(m))
          .filter((m: any) => !isKadiv || m.division === user.division)
      );
    } catch {
      let overrides: Record<string, any> = {};
      try {
        const raw = localStorage.getItem('simak_whitelist_overrides');
        if (raw) overrides = JSON.parse(raw);
      } catch {}

      setWhitelistMembers(
        DEFAULT_SAMPLE_WHITELIST.map((d: any) => {
          const studentId = normalizeStudentId(d.npm || d.nim);
          return sanitizeMemberIdentity({
            ...d,
            npm: studentId,
            nim: studentId,
            ...(overrides[studentId] || {}),
          });
        }).filter((m: any) => !isKadiv || m.division === user.division)
      );
    } finally {
      setIsLoadingWhitelist(false);
    }
  };

  // Tambah Anggota Resmi ke Whitelist (SK BPH)
  const handleAddWhitelistMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whiteNpm.trim() || !whiteFullName.trim()) {
      showToast('NPM dan Nama Lengkap wajib diisi!', 'warning');
      return;
    }

    setIsSavingWhitelist(true);
    try {
      localStorage.removeItem('simak_whitelist_cleared_all');
    } catch {}
    if (user.id.startsWith('demo-')) {
      const newMember = {
        npm: whiteNpm.trim(),
        nim: whiteNpm.trim(),
        full_name: whiteFullName.trim(),
        division: whiteDivision as Division,
        role: whiteRole,
        jabatan: whiteJabatan,
        study_program: whiteStudyProgram.trim() || undefined,
        semester: Number(whiteSemester),
        gender: whiteGender,
        penerimaan: Number(whitePenerimaan),
        is_claimed: false,
        created_at: new Date().toISOString(),
      };
      setWhitelistMembers([newMember, ...whitelistMembers]);
      setShowAddWhitelistModal(false);
      setWhiteNpm('');
      setWhiteFullName('');
      setWhiteDivision('Publikasi dan Sosialisasi');
      setWhiteRole('member');
      setWhiteJabatan('Anggota');
      setWhiteStudyProgram('');
      setWhiteSemester(5);
      setWhiteGender('L');
      setWhitePenerimaan(1);
      setIsSavingWhitelist(false);
      showToast(`Sukses menambahkan ${whiteFullName} (${whiteJabatan || whiteRole}) ke SK Whitelist!`, 'success');
      return;
    }
    try {
      const baseInsertPayload = {
        npm: whiteNpm.trim(),
        nim: whiteNpm.trim(),
        full_name: whiteFullName.trim(),
        division: whiteDivision,
        role: whiteRole,
        is_claimed: false,
      };
      const extendedInsertPayload = {
        ...baseInsertPayload,
        jabatan: whiteJabatan,
        study_program: whiteStudyProgram.trim() || null,
        semester: Number(whiteSemester),
        gender: whiteGender,
        penerimaan: Number(whitePenerimaan),
      };

      let { error } = await (supabase.from('authorized_members') as any).insert(extendedInsertPayload);
      if (error && error.code !== '23505') {
        const fallback = await (supabase.from('authorized_members') as any).insert(baseInsertPayload);
        error = fallback.error;
      }

      if (error) {
        if (error.code === '23505') {
          throw new Error('NPM ini sudah terdaftar dalam SK / Whitelist.');
        }
        throw error;
      }

      await syncMemberUpdate({
        npm: whiteNpm.trim(),
        fullName: whiteFullName.trim(),
        division: whiteDivision,
        role: whiteRole,
        jabatan: whiteJabatan,
        study_program: whiteStudyProgram.trim() || undefined,
        semester: Number(whiteSemester),
        gender: whiteGender,
        penerimaan: Number(whitePenerimaan),
      });

      showToast(`Sukses menambahkan ${whiteFullName} (${whiteJabatan || whiteRole}) ke SK Whitelist!`, 'success');
      setShowAddWhitelistModal(false);
      setWhiteNpm('');
      setWhiteFullName('');
      setWhiteDivision('Publikasi dan Sosialisasi');
      setWhiteRole('member');
      setWhiteJabatan('Anggota');
      setWhiteStudyProgram('');
      setWhiteSemester(5);
      setWhiteGender('L');
      setWhitePenerimaan(1);
      loadWhitelistMembers();
    } catch (err: any) {
      showToast(err.message || 'Gagal menambahkan anggota ke SK Whitelist.', 'error');
    } finally {
      setIsSavingWhitelist(false);
    }
  };

  // State Import CSV Massal Whitelist
  const [showImportCsvModal, setShowImportCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [isImportingCsv, setIsImportingCsv] = useState(false);

  // Parser & Handler Import Massal CSV
  const handleImportCsv = async () => {
    if (!csvText.trim()) {
      showToast('Masukkan atau upload data teks CSV terlebih dahulu.', 'warning');
      return;
    }

    setIsImportingCsv(true);
    if (user.id.startsWith('demo-')) {
      const lines = csvText
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      const toInsert: Array<{
        npm: string;
        nim?: string;
        full_name: string;
        division: Division;
        role: Role;
        is_claimed: boolean;
        created_at: string;
      }> = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (i === 0 && (line.toLowerCase().includes('npm') || line.toLowerCase().includes('nim') || line.toLowerCase().includes('nama'))) {
          continue;
        }

        const delimiter = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',';
        const parts = line.split(delimiter).map((p) => p.trim().replace(/^["']|["']$/g, ''));

        if (parts.length >= 2) {
          const rawNpm = parts[0].replace(/\s+/g, '');
          const fullName = parts[1];
          let division: Division = 'Publikasi dan Sosialisasi';
          let role: Role = 'member';

          if (parts[2]) {
            division = parts[2] as Division;
          }
          if (parts[3]) {
            const roleInput = parts[3].toLowerCase();
            if (roleInput.includes('kadiv') || roleInput.includes('kepala')) role = 'kadiv';
            else if (roleInput.includes('admin') || roleInput.includes('bph')) role = 'admin';
          }

          if (rawNpm && fullName) {
            toInsert.push({
              npm: rawNpm,
              nim: rawNpm,
              full_name: fullName,
              division,
              role,
              is_claimed: false,
              created_at: new Date().toISOString(),
            });
          }
        }
      }

      try {
        localStorage.removeItem('simak_whitelist_cleared_all');
      } catch {}

      setWhitelistMembers([...toInsert, ...whitelistMembers]);
      setShowImportCsvModal(false);
      setCsvText('');
      setIsImportingCsv(false);
      showToast(`Berhasil mengimpor ${toInsert.length} data anggota resmi ke SK Whitelist!`, 'success');
      return;
    }
    try {
      const lines = csvText
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      const validDivisions: Division[] = [
        'Belum Ada Divisi',
        'Publikasi dan Sosialisasi',
        'Lingkungan Hidup',
        'Pendidikan',
        'Pengabdian Masyarakat',
        'Kewirausahaan',
        'BPH',
      ];

      const toInsert: Array<{
        npm: string;
        nim: string;
        full_name: string;
        division: Division;
        role: Role;
        study_program?: string | null;
        semester?: number | null;
        gender?: 'L' | 'P' | null;
        penerimaan?: number | null;
        is_claimed: boolean;
      }> = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Abaikan baris header jika ada kata NPM/NIM/NAMA
        if (i === 0 && (line.toLowerCase().includes('npm') || line.toLowerCase().includes('nim')) && line.toLowerCase().includes('nama')) {
          continue;
        }

        // Dukung pemisah koma (,) atau titik koma (;) atau tab
        const delimiter = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',';
        const cols = line.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''));

        if (cols.length >= 2) {
          const rawId = cols[0];
          const full_name = cols[1];
          let division: Division = 'Belum Ada Divisi';
          let role: Role = 'member';

          if (cols.length >= 3 && cols[2]) {
            const rawDiv = cols[2];
            const matched = validDivisions.find(
              (vd) => vd.toLowerCase() === rawDiv.toLowerCase()
            );
            if (matched) division = matched;
          }

          if (cols.length >= 4 && cols[3]) {
            const rawRole = cols[3].toLowerCase();
            if (rawRole.includes('kadiv') || rawRole.includes('kepala')) {
              role = 'kadiv';
            } else if (rawRole.includes('admin') || rawRole.includes('bph')) {
              role = 'admin';
            }
          }

          const study_program = cols[4] ? cols[4] : null;
          const semester = cols[5] && !Number.isNaN(Number(cols[5])) ? Number(cols[5]) : null;
          const rawGender = cols[6]?.toUpperCase();
          const gender = rawGender === 'L' || rawGender === 'P' ? (rawGender as 'L' | 'P') : null;
          const penerimaan = cols[7] && !Number.isNaN(Number(cols[7])) ? Number(cols[7]) : null;

          if (rawId && full_name) {
            toInsert.push({
              npm: rawId,
              nim: rawId,
              full_name,
              division,
              role,
              ...(study_program ? { study_program } : {}),
              ...(semester ? { semester } : {}),
              ...(gender ? { gender } : {}),
              ...(penerimaan ? { penerimaan } : {}),
              is_claimed: false,
            });
          }
        }
      }

      if (toInsert.length === 0) {
        throw new Error('Tidak ada baris data valid yang terbaca. Pastikan format: NPM, Nama Lengkap, Divisi, Role');
      }

      const { error } = await (supabase.from('authorized_members') as any).upsert(toInsert, {
        onConflict: 'npm',
        ignoreDuplicates: false,
      });

      if (error) throw error;

      showToast(`Berhasil mengimpor ${toInsert.length} data anggota resmi ke SK Whitelist!`, 'success');
      setShowImportCsvModal(false);
      setCsvText('');
      loadWhitelistMembers();
    } catch (err: any) {
      showToast(err.message || 'Gagal memproses impor CSV.', 'error');
    } finally {
      setIsImportingCsv(false);
    }
  };

  // Hapus Anggota dari Whitelist
  const handleDeleteWhitelist = async (identifier: string, npm: string) => {
    if (!npm) return showToast('NPM utama anggota tidak ditemukan.', 'error');
    if (!confirm(`Yakin ingin menghapus ${identifier} dari daftar SK Whitelist?`)) return;

    if (!user.id.startsWith('demo-')) {
      const { data, error } = await supabase.from('authorized_members')
        .delete().eq('npm', npm).select('npm').maybeSingle();
      if (error || !data) return showToast('Anggota tidak dapat dihapus dari daftar resmi.', 'error');
    }

    // Hapus dari state dan overrides lokal secara instan
    setWhitelistMembers((prev) => prev.filter((m) => m.npm !== npm));
    try {
      const raw = localStorage.getItem('simak_whitelist_overrides');
      if (raw) {
        const overrides = JSON.parse(raw);
        delete overrides[identifier];
        localStorage.setItem('simak_whitelist_overrides', JSON.stringify(overrides));
      }
    } catch {}

    showToast(`NPM ${identifier} berhasil dihapus dari SK Whitelist.`, 'success');
  };

  // Hapus Semua Anggota dari Whitelist
  const handleDeleteAllWhitelist = async () => {
    if (whitelistMembers.length === 0) return;
    if (!confirm(`Yakin ingin menghapus SEMUA (${whitelistMembers.length}) anggota dari daftar SK Whitelist?`)) return;

    setWhitelistMembers([]);
    try {
      localStorage.setItem('simak_whitelist_cleared_all', 'true');
      localStorage.removeItem('simak_whitelist_overrides');
    } catch {}

    if (user.id.startsWith('demo-')) {
      showToast('Semua anggota berhasil dihapus dari SK Whitelist.', 'info');
      return;
    }

    try {
      await (supabase.from('authorized_members') as any)
        .delete()
        .neq('npm', '');
      showToast('Semua anggota berhasil dihapus dari SK Whitelist.', 'info');
    } catch (err: any) {
      console.warn('Database note:', err);
      showToast('Semua anggota dihapus dari tampilan whitelist lokal.', 'info');
    }
  };

  useEffect(() => {
    purgeSuperAdminFromCache();

    // Pastikan avatar user saat ini tersimpan di key NPM & ID agar tersinkronisasi 100%
    try {
      const cleanUserNpm = normalizeStudentId(user.npm || user.nim || '');
      const avatarById = user.id ? localStorage.getItem('simak_avatar_' + user.id) : null;
      const avatarByNpm = cleanUserNpm ? localStorage.getItem('simak_avatar_' + cleanUserNpm) : null;
      const effectiveAvatar = avatarById || avatarByNpm;
      if (effectiveAvatar) {
        if (user.id && !avatarById) localStorage.setItem('simak_avatar_' + user.id, effectiveAvatar);
        if (cleanUserNpm && !avatarByNpm) localStorage.setItem('simak_avatar_' + cleanUserNpm, effectiveAvatar);
      }
    } catch {}

    loadAdminData();
    loadWhitelistMembers();

    const handleSyncEvent = (event: any) => {
      const detail = event?.detail;
      if (!detail?.npm) return;
      const cleanTargetId = normalizeStudentId(detail.npm);

      setWhitelistMembers((prev) =>
        prev.map((m) => {
          if (normalizeStudentId(m.npm || m.nim) === cleanTargetId) {
            return {
              ...m,
              full_name: detail.full_name || m.full_name,
              division: detail.division || m.division,
              role: detail.role || m.role,
              jabatan: detail.jabatan !== undefined ? detail.jabatan : m.jabatan,
            };
          }
          return m;
        })
      );

      setEvaluations((prev) =>
        prev.map((ev) => {
          if (normalizeStudentId(ev.npm || ev.nim) === cleanTargetId) {
            return {
              ...ev,
              full_name: detail.full_name || ev.full_name,
              division: detail.division || ev.division,
              role: detail.role || ev.role,
              jabatan: detail.jabatan !== undefined ? detail.jabatan : (ev as any).jabatan,
            };
          }
          return ev;
        })
      );
    };

    const handleJabatanSync = () => {
      setMasterJabatanList(getMasterJabatanList());
    };

    const handleDivisionSync = () => {
      setMasterDivisionsList(getMasterDivisions());
    };

    // Listener Event Sync & Attendance Sync
    const handleEventSync = (e: any) => {
      const syncedEvent = e?.detail;
      if (!syncedEvent?.id) return;
      setEvents((prev) => [syncedEvent, ...prev.filter((ev) => ev.id !== syncedEvent.id)]);
      loadAdminData();
    };

    const handlePointSettingsUpdated = () => {
      loadAdminData();
    };

    const handleEventDeleted = (e: any) => {
      const delId = e?.detail?.id;
      if (!delId) return;
      setEvents((prev) => prev.filter((ev) => ev.id !== delId));
    };

    const handleAttDeleted = (e: any) => {
      const delId = e?.detail?.id;
      if (!delId) return;
      setParticipants((prev) => prev.filter((p) => p.id !== delId));
      setPendingIzin((prev) => prev.filter((p) => p.id !== delId));
    };

    const handleAttSubmitted = (e?: any) => {
      const d = e?.detail;
      if (d) {
        const cleanUserNpm = normalizeStudentId(user.npm || user.nim || '');
        if (d.event_id && (d.user_id === user.id || normalizeStudentId(d.npm || d.nim) === cleanUserNpm)) {
          setBphAttendedEventIds((prev) => Array.from(new Set([...prev, d.event_id])));
        }
      }
      loadAdminData();
    };

    const handlePeriodSync = () => {
      const allPeriods = getAcademicPeriods();
      setAcademicPeriods(allPeriods);
      const active = allPeriods.find((p) => p.isActive);
      if (active) {
        setSelectedSemester(active.name);
      }
    };

    const handleLockSync = (e: any) => {
      const detail = e?.detail;
      if (detail?.eventId) {
        setEvents((prev) =>
          prev.map((ev) => (ev.id === detail.eventId ? { ...ev, is_active: detail.is_active } : ev))
        );
      }
    };

    const handleAvatarUpdated = (e: any) => {
      const detail = e?.detail;
      if (!detail) return;
      const cleanNpm = normalizeStudentId(detail.npm || '');
      setEvaluations((prev) =>
        prev.map((ev) => {
          if (
            ev.user_id === detail.userId ||
            (cleanNpm && normalizeStudentId(ev.npm || ev.nim) === cleanNpm)
          ) {
            return { ...ev, avatar_url: detail.avatarUrl };
          }
          return ev;
        })
      );
    };

    const cleanupMesh = initMeshSync({
      onEventMutated: (ev) => {
        handleEventSync({ detail: ev });
      },
      onEventDeleted: (eventId) => {
        handleEventDeleted({ detail: { id: eventId } });
      },
      onAttendanceMutated: (record) => {
        handleAttSubmitted({ detail: record });
      },
      onAttendanceDeleted: (attId, evId) => {
        handleAttDeleted({ detail: { id: attId, eventId: evId } });
      },
    });

    const handlePublishUpdated = (e: any) => {
      if (e?.detail) setLeaderboardPublish(e.detail);
      else setLeaderboardPublish(getLeaderboardPublishState());
    };

    window.addEventListener('simak_leaderboard_publish_updated', handlePublishUpdated);
    window.addEventListener('simak_member_sync', handleSyncEvent);
    window.addEventListener('simak_event_sync', handleEventSync);
    window.addEventListener('simak_point_settings_updated', handlePointSettingsUpdated);
    window.addEventListener('simak_event_lock_sync', handleLockSync);
    window.addEventListener('simak_event_deleted', handleEventDeleted);
    window.addEventListener('simak_attendance_deleted', handleAttDeleted);
    window.addEventListener('simak_attendance_submitted', handleAttSubmitted);
    window.addEventListener('simak_attendance_sync', handleAttSubmitted);
    window.addEventListener('simak_evaluations_sync', handleAttSubmitted);
    window.addEventListener('simak_leaderboard_sync', handleAttSubmitted);
    window.addEventListener('simak_period_sync', handlePeriodSync);
    window.addEventListener('simak_avatar_updated', handleAvatarUpdated);
    window.addEventListener('simak_jabatan_sync', handleJabatanSync);
    window.addEventListener('simak_division_sync', handleDivisionSync);

    return () => {
      cleanupMesh();
      window.removeEventListener('simak_leaderboard_publish_updated', handlePublishUpdated);
      window.removeEventListener('simak_member_sync', handleSyncEvent);
      window.removeEventListener('simak_event_sync', handleEventSync);
      window.removeEventListener('simak_point_settings_updated', handlePointSettingsUpdated);
      window.removeEventListener('simak_event_lock_sync', handleLockSync);
      window.removeEventListener('simak_event_deleted', handleEventDeleted);
      window.removeEventListener('simak_attendance_deleted', handleAttDeleted);
      window.removeEventListener('simak_attendance_submitted', handleAttSubmitted);
      window.removeEventListener('simak_attendance_sync', handleAttSubmitted);
      window.removeEventListener('simak_evaluations_sync', handleAttSubmitted);
      window.removeEventListener('simak_period_sync', handlePeriodSync);
      window.removeEventListener('simak_avatar_updated', handleAvatarUpdated);
      window.removeEventListener('simak_jabatan_sync', handleJabatanSync);
      window.removeEventListener('simak_division_sync', handleDivisionSync);
    };
  }, []);

  // Fetch Peserta Kegiatan Sesi Terpilih
  const handleOpenParticipants = async (eventItem: EventType) => {
    setSelectedEventForParticipants(eventItem);
    setIsLoadingParticipants(true);
    setParticipants([]);

    const appendLocalAndSeeded = (baseList: EventParticipant[]): EventParticipant[] => {
      const merged = [...baseList];
      try {
        const localAll = localStorage.getItem('simak_all_attendances');
        if (localAll) {
          const parsed = JSON.parse(localAll);
          for (const p of parsed) {
            if (p.event_id !== eventItem.id) continue;
            const pNpm = normalizeStudentId(p.npm || p.nim || p.member_npm);
            const exists = merged.some(
              (e) => e.user_id === p.user_id || (pNpm && normalizeStudentId(e.npm || e.nim) === pNpm)
            );
            if (!exists) merged.push(p);
          }
        }
      } catch {}

      for (const sa of DEFAULT_SEEDED_ATTENDANCES_60) {
        const isSameEvent =
          sa.event_id === eventItem.id ||
          (sa.event_title &&
            eventItem.title &&
            sa.event_title.trim().toLowerCase() === eventItem.title.trim().toLowerCase());
        if (!isSameEvent) continue;
        const exists = merged.some(
          (e) => e.user_id === sa.user_id || normalizeStudentId(e.npm || e.nim) === sa.npm
        );
        if (!exists) {
          merged.push({
            id: sa.id,
            user_id: sa.user_id,
            status: sa.status,
            verified: sa.verified,
            scanned_at: sa.scanned_at,
            proof_url: null,
            full_name: sa.full_name,
            npm: sa.npm,
            nim: sa.nim,
            division: sa.division,
          });
        }
      }

      return filterDeletedAttendances(merged).map((p) => sanitizeMemberIdentity(p) as EventParticipant);
    };

    try {
      const { data: attList } = await supabase
        .from('attendances')
        .select('id, user_id, status, proof_url, verified, scanned_at')
        .eq('event_id', eventItem.id);

      let enrichedList: EventParticipant[] = [];
      if (attList && attList.length > 0) {
        const userIds = attList.map((a: any) => a.user_id);
        const { data: userProfiles } = await supabase
          .from('profiles')
          .select('id, full_name, npm, nim, division')
          .in('id', userIds);

        const userMap = new Map((userProfiles || []).map((u: any) => [u.id, u]));

        enrichedList = attList.map((a: any) => {
          const u: any = userMap.get(a.user_id);
          const studentId = u?.npm || u?.nim || '-';
          return {
            id: a.id,
            user_id: a.user_id,
            status: a.status,
            verified: a.verified,
            scanned_at: a.scanned_at,
            proof_url: a.proof_url,
            full_name: u?.full_name || 'Anggota GenBI',
            npm: studentId,
            nim: studentId,
            division: u?.division || '-',
          };
        });
      }

      setParticipants(appendLocalAndSeeded(enrichedList));
    } catch {
      setParticipants(appendLocalAndSeeded([]));
    } finally {
      setIsLoadingParticipants(false);
    }
  };

  // Toggle Buka / Kunci Sesi Absensi (Persisten Lokal & Supabase)
  const handleToggleEventActive = async (eventId: string, currentStatus: boolean) => {
    const nextStatus = !currentStatus;
    const targetEv = events.find((e) => e.id === eventId);
    try {
      await toggleEventLock(eventId, nextStatus);
      setEvents((prev) =>
        prev.map((e) => (e.id === eventId ? { ...e, is_active: nextStatus } : e))
      );

      // Notifikasi Push Web PWA jika sesi baru saja dibuka
      if (nextStatus && targetEv) {
        notifySessionOpened(targetEv.title, targetEv.points || 100);
      }

      // Catat Audit Trail Log
      recordAuditLog({
        actorName: user.fullName,
        actorRole: 'BPH',
        actionType: 'EVENT_SESSION_TOGGLE',
        target: targetEv?.title || eventId,
        description: nextStatus
          ? `Membuka sesi presensi untuk agenda "${targetEv?.title || eventId}" (+${targetEv?.points || 100} Poin).`
          : `Mengunci sesi presensi untuk agenda "${targetEv?.title || eventId}".`,
      });

      showToast(
        nextStatus
          ? `Sesi presensi "${targetEv?.title || 'Agenda'}" berhasil dibuka!`
          : `Sesi presensi "${targetEv?.title || 'Agenda'}" berhasil dikunci!`,
        nextStatus ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast('Gagal mengubah status sesi: ' + (err.message || 'Terjadi kesalahan'), 'error');
    }
  };

  // Toggle / Test Web Push Notification PWA BPH
  const handleTogglePushNotification = async () => {
    if (isPushEnabled) {
      sendWebNotification('Pengingat BPH SIMAK GENBI 🔔', {
        body: 'Notifikasi presensi dan sesi operasional BPH aktif.',
        icon: '/logo-genbi.png',
      });
      showToast('Notifikasi browser aktif! Tes notifikasi telah dikirim ke perangkat Anda.', 'success');
    } else {
      const res = await requestNotificationPermission();
      if (res.granted) {
        setIsPushEnabled(true);
        showToast('Notifikasi pengingat sesi presensi berhasil diaktifkan!', 'success');
      } else {
        showToast('Izin notifikasi tidak diizinkan oleh browser.', 'warning');
      }
    }
  };

  // Generate Token Otomatis
  const generateRandomToken = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let res = 'GENBI-';
    for (let i = 0; i < 6; i++) {
      res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewToken(res);
  };

  // Submit Acara Baru
  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newToken.trim()) return;

    setIsSubmittingEvent(true);
    const eventPayload: any = {
      title: newTitle.trim(),
      category: newCategory,
      event_date: newDate ? new Date(newDate).toISOString() : new Date().toISOString(),
      points: Number(newPoints),
      qr_token: newToken.trim().toUpperCase(),
      is_active: true,
      require_location: requireLocation,
      location_name: newLocation.trim() || 'Kampus Universitas Majalengka',
      target_lat: -6.8362, // Kampus UNMA Majalengka
      target_lng: 108.2275,
      radius_meters: Number(targetRadius),
    };

    try {
      const result = await saveOrUpdateEvent(eventPayload);
      setEvents((prev) => [result.event, ...prev.filter((ev) => ev.id !== result.event.id)]);
      setShowCreateModal(false);
      setNewTitle('');
      setNewToken('');
      setNewLocation('Kampus Universitas Majalengka');
      setRequireLocation(false);

      recordAuditLog({
        actorName: user.fullName,
        actorRole: 'BPH',
        actionType: 'EVENT_CREATE',
        target: newTitle.trim(),
        description: `Membuat agenda baru "${newTitle.trim()}" kategori ${newCategory} (+${newPoints} Poin).`,
      });

      showToast(`Sesi kegiatan "${newTitle}" berhasil dibuat dan sesi presensi aktif!`, 'success');
    } catch (err: any) {
      showToast('Gagal membuat acara: ' + (err.message || 'Terjadi kesalahan sistem'), 'error');
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  // Presensi Mandiri Akun BPH (1-Klik Hadir Langsung - Sinkron 100% ke Seluruh Halaman)
  const handleSelfAttendanceBph = async (ev: EventType) => {
    if (bphAttendedEventIds.includes(ev.id)) {
      showToast(`Anda sudah tercatat hadir pada kegiatan "${ev.title}".`, 'info');
      return;
    }

    const confirmAtt = window.confirm(
      `Konfirmasi Presensi BPH:\n\n` +
      `Nama: ${user.fullName} (BPH)\n` +
      `Kegiatan: ${ev.title}\n` +
      `Bobot Poin: +${ev.points || 100} Poin\n\n` +
      `Catat kehadiran mandiri Anda sekarang?`
    );
    if (!confirmAtt) return;

    setIsSubmittingBphAtt(true);
    try {
      const cleanUserNpm = normalizeStudentId(user.npm || user.nim || '');
      
      // Catat presensi secara terpadu ke Supabase, storage personal, shared cache, dan overrides
      const attRecord = await recordUnifiedAttendance({
        eventId: ev.id,
        userId: user.id,
        userFullName: user.fullName,
        userNpm: cleanUserNpm,
        userDivision: user.division || 'BPH',
        userRole: user.role || 'admin',
        eventTitle: ev.title,
        eventPoints: ev.points || 100,
        eventCategory: ev.category,
        eventDate: ev.event_date,
        agendaCount: events.length,
        status: 'hadir',
        verified: true,
      });

      // 1. Update state bphAttendedEventIds
      setBphAttendedEventIds((prev) => Array.from(new Set([...prev, ev.id])));

      // 2. Update evaluasi poin BPH di tabel Leaderboard
      setEvaluations((prev) => {
        const nextList = prev.map((item) => {
          if (
            item.user_id === user.id ||
            normalizeStudentId(item.npm || item.nim) === cleanUserNpm
          ) {
            const nextHadir = (item.total_hadir || 0) + 1;
            const nextPoints = (item.total_points || 0) + (ev.points || 100);
            const nextPct = Math.min(100, Math.round((nextHadir / Math.max(1, events.length)) * 100));
            const nextPredicate: any = computeEvaluationPredicate(nextPoints, nextPct);
            return {
              ...item,
              total_hadir: nextHadir,
              total_points: nextPoints,
              attendance_percentage: nextPct,
              predicate: nextPredicate,
            };
          }
          return item;
        });
        return nextList.sort(compareEvaluationRanking);
      });

      // 3. Jika modal detail peserta kegiatan sedang terbuka untuk acara ini, tambahkan seketika
      if (selectedEventForParticipants && selectedEventForParticipants.id === ev.id) {
        setParticipants((prev) => {
          const exists = prev.some((p) => p.user_id === user.id || normalizeStudentId(p.npm || p.nim) === cleanUserNpm);
          if (exists) return prev;
          return [
            {
              id: attRecord.id,
              user_id: user.id,
              status: 'hadir',
              verified: true,
              scanned_at: attRecord.scanned_at,
              full_name: user.fullName,
              npm: cleanUserNpm,
              nim: cleanUserNpm,
              division: user.division || 'BPH',
            },
            ...prev,
          ];
        });
      }

      showToast(`✓ Presensi Mandiri BPH Berhasil! (+${ev.points || 100} Poin)`, 'success');
    } catch (err: any) {
      showToast('Gagal mencatat presensi BPH: ' + (err.message || 'Terjadi kesalahan sistem'), 'error');
    } finally {
      setIsSubmittingBphAtt(false);
    }
  };

  // Buka Modal Edit Acara
  const handleOpenEditEvent = (ev: EventType) => {
    setEditingEvent(ev);
    setEditEventTitle(ev.title);
    setEditEventCategory(ev.category);
    setEditEventDate(toDatetimeLocalWIB(ev.event_date));
    setEditEventPoints(ev.points || 100);
    setEditEventToken(ev.qr_token || '');
    setEditEventLocation(ev.location_name || 'Kampus Universitas Majalengka');
    setEditEventRequireLocation(ev.require_location || false);
    setEditEventRadius(ev.radius_meters || 250);
    setShowEditEventModal(true);
  };

  // Simpan Perubahan Edit Acara
  const handleUpdateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || !editEventTitle.trim() || !editEventToken.trim()) return;

    setIsUpdatingEvent(true);
    const updatedPayload = {
      title: editEventTitle.trim(),
      category: editEventCategory,
      event_date: editEventDate ? new Date(editEventDate).toISOString() : editingEvent.event_date,
      points: Number(editEventPoints),
      qr_token: editEventToken.trim().toUpperCase(),
      require_location: editEventRequireLocation,
      location_name: editEventLocation.trim() || 'Kampus Universitas Majalengka',
      radius_meters: Number(editEventRadius),
    };

    try {
      const result = await saveOrUpdateEvent({ id: editingEvent.id, ...updatedPayload });
      setEvents((prev) =>
        prev.map((ev) => (ev.id === editingEvent.id ? result.event : ev))
      );
      setShowEditEventModal(false);
      setEditingEvent(null);
      await loadAdminData();
      showToast(
        result.source === 'database'
          ? `Agenda "${editEventTitle}" diperbarui di database & poin seluruh peserta ikut disesuaikan!`
          : `Agenda "${editEventTitle}" diperbarui & poin peserta disesuaikan secara lokal.`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal memperbarui acara: ' + (err.message || 'Terjadi kesalahan'), 'error');
    } finally {
      setIsUpdatingEvent(false);
    }
  };

  // Hapus Acara
  const handleDeleteEvent = async (eventId: string, title: string) => {
    if (!confirm(`Hapus agenda "${title}"?\n\nPERINGATAN: Seluruh riwayat presensi yang terkait dengan agenda ini juga akan ikut terhapus.`)) return;

    try {
      await deleteEventPermanently(eventId);
      setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
      recordAuditLog({
        actorName: user.fullName,
        actorRole: 'BPH',
        actionType: 'EVENT_DELETE',
        target: title,
        description: `Menghapus agenda kegiatan "${title}" secara permanen dari sistem.`,
      });
      showToast(`Agenda "${title}" berhasil dihapus.`, 'info');
    } catch (err: any) {
      showToast('Gagal menghapus acara: ' + err.message, 'error');
    }
  };

  // Buka Modal Edit SK Whitelist
  const handleOpenEditWhitelist = (item: {
    npm: string;
    nim?: string;
    full_name: string;
    division: Division;
    role: Role;
    jabatan?: string;
    is_claimed: boolean;
  }) => {
    setEditingWhitelist(item);
    setEditWhiteFullName(item.full_name);
    setEditWhiteDivision(item.division);
    setEditWhiteRole(item.role);
    setEditWhiteJabatan(resolveUserJabatan(item));
    setEditWhiteStudyProgram((item as any).study_program || '');
    setEditWhiteSemester(Number((item as any).semester || 5));
    setEditWhiteGender(((item as any).gender as 'L' | 'P') || 'L');
    setEditWhitePenerimaan(Number((item as any).penerimaan || 1));
    setShowEditWhitelistModal(true);
  };

  // Simpan Perubahan SK Whitelist
  const handleUpdateWhitelist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWhitelist || !editWhiteFullName.trim()) {
      showToast('Nama Lengkap tidak boleh kosong!', 'warning');
      return;
    }

    setIsUpdatingWhitelist(true);
    const cleanTargetId = normalizeStudentId(editingWhitelist.npm || editingWhitelist.nim);
    const updatedPayload = {
      full_name: editWhiteFullName.trim(),
      division: editWhiteDivision as Division,
      role: editWhiteRole,
      jabatan: editWhiteJabatan,
      study_program: editWhiteStudyProgram.trim() || undefined,
      semester: Number(editWhiteSemester),
      gender: editWhiteGender,
      penerimaan: Number(editWhitePenerimaan),
    };

    // 1. Perbarui state whitelist secara instan di UI
    setWhitelistMembers((prev) =>
      prev.map((m) => {
        const mId = normalizeStudentId(m.npm || m.nim);
        if (mId === cleanTargetId) {
          return {
            ...m,
            ...updatedPayload,
          };
        }
        return m;
      })
    );

    // 2. Perbarui state Rekap Keaktifan (Evaluations / Leaderboard) secara instan di UI
    setEvaluations((prev) =>
      prev.map((ev) => {
        const evId = normalizeStudentId(ev.npm || ev.nim);
        if (evId === cleanTargetId) {
          return {
            ...ev,
            full_name: editWhiteFullName.trim(),
            division: editWhiteDivision as Division,
            role: editWhiteRole,
            jabatan: editWhiteJabatan,
          };
        }
        return ev;
      })
    );

    // 3. Sinkronisasikan secara menyeluruh ke Database Supabase, LocalStorage, dan Session
    await syncMemberUpdate({
      npm: cleanTargetId,
      nim: editingWhitelist.nim,
      fullName: editWhiteFullName.trim(),
      division: editWhiteDivision,
      role: editWhiteRole,
      jabatan: editWhiteJabatan,
      study_program: editWhiteStudyProgram.trim() || undefined,
      semester: Number(editWhiteSemester),
      gender: editWhiteGender,
      penerimaan: Number(editWhitePenerimaan),
    });

    setShowEditWhitelistModal(false);
    setEditingWhitelist(null);
    setIsUpdatingWhitelist(false);
    showToast(`Data SK untuk ${editWhiteFullName} (${editWhiteJabatan}) berhasil diperbarui & disinkronkan ke seluruh sistem!`, 'success');
  };

  // Hapus / Batalkan Pengajuan Izin
  const handleDeleteIzin = async (id: string, memberName: string) => {
    if (!confirm(`Hapus / batalkan pengajuan izin dari ${memberName}?`)) return;

    try {
      const matched = pendingIzin.find((p) => p.id === id);
      await deleteAttendanceRecord(id, matched?.event_id, {
        userId: matched?.user_id,
        npm: matched?.member_npm || matched?.member_nim,
      });
      setPendingIzin((prev) => prev.filter((p) => p.id !== id));
      showToast('Pengajuan izin berhasil dihapus.', 'info');
      loadAdminData();
    } catch (err: any) {
      showToast('Gagal menghapus izin: ' + (err?.message || 'Terjadi kesalahan'), 'error');
    }
  };

  // Hapus Presensi Peserta pada Kegiatan Tertentu
  const handleDeleteParticipant = async (attendanceId: string, memberName: string) => {
    if (!confirm(`Hapus riwayat presensi untuk "${memberName}" pada agenda ini?`)) return;

    try {
      const matchedParticipant = participants.find((p) => p.id === attendanceId);
      const eventPoints = selectedEventForParticipants?.points || 100;
      const deductionPoints =
        matchedParticipant?.status === 'izin' || matchedParticipant?.status === 'sakit'
          ? (getPointSettings().izinSakitPoints ?? 30)
          : matchedParticipant?.status === 'alfa'
          ? 0
          : eventPoints;
      const targetUserId = matchedParticipant?.user_id;
      const targetNpm = matchedParticipant?.npm || matchedParticipant?.nim;

      // 1. Jalankan fungsi hapus terpadu (Supabase, blacklist cloud+lokal, cache all_attendances, user sessions & sinkronisasi mesh realtime)
      await deleteAttendanceRecord(attendanceId, selectedEventForParticipants?.id, {
        userId: targetUserId,
        npm: targetNpm,
        points: deductionPoints,
      });

      // 2. Perbarui state peserta saat ini
      setParticipants((prev) => prev.filter((p) => p.id !== attendanceId));

      // 3. Kurangi poin peserta di tabel evaluasi secara instan
      let updatedTargetEval: MemberEvaluation | null = null;
      setEvaluations((prev) =>
        prev.map((ev) => {
          if (
            (targetNpm && (ev.npm === targetNpm || ev.nim === targetNpm)) ||
            (targetUserId && ev.user_id === targetUserId)
          ) {
            const nextPts = Math.max(0, (ev.total_points || 0) - deductionPoints);
            const nextHadir =
              matchedParticipant?.status === 'izin' || matchedParticipant?.status === 'sakit' || matchedParticipant?.status === 'alfa'
                ? (ev.total_hadir || 0)
                : Math.max(0, (ev.total_hadir || 1) - 1);
            const nextPredicate: EvaluationPredicate = computeEvaluationPredicate(
              nextPts,
              Math.min(100, Math.round((nextHadir / Math.max(1, events.length)) * 100))
            );
            const updated: MemberEvaluation = {
              ...ev,
              total_points: nextPts,
              total_hadir: nextHadir,
              predicate: nextPredicate,
            };
            updatedTargetEval = updated;
            return updated;
          }
          return ev;
        })
      );

      // Simpan perubahan ke Cloud evaluations dan local storage overrides
      if (updatedTargetEval) {
        saveEvaluationCloud(updatedTargetEval).catch(() => {});
        try {
          const rawOv = localStorage.getItem('simak_evaluations_overrides');
          const ov = rawOv ? JSON.parse(rawOv) : {};
          if (targetNpm) ov[targetNpm] = updatedTargetEval;
          if (targetUserId) ov[targetUserId] = updatedTargetEval;
          localStorage.setItem('simak_evaluations_overrides', JSON.stringify(ov));
        } catch {}
      }

      showToast(`Presensi untuk ${memberName} berhasil dihapus dari sistem!`, 'info');
      loadAdminData();
    } catch (err: any) {
      showToast('Gagal menghapus presensi: ' + err.message, 'error');
    }
  };

  // Presensi Manual Anggota oleh Admin
  const handleAddManualAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventForParticipants || !manualMemberNpm.trim()) {
      showToast('Pilih atau masukkan NPM anggota!', 'warning');
      return;
    }

    setIsSubmittingManualAtt(true);
    const targetNpm = manualMemberNpm.trim();

    try {
      const { data: profData } = await supabase
        .from('profiles')
        .select('id, full_name, npm, nim, division')
        .or(identityFilter(['npm', targetNpm], ['nim', targetNpm]))
        .maybeSingle();

      const safeProf = profData ? sanitizeMemberIdentity(profData) : null;
      let targetUserId = safeProf?.id;
      let targetName = safeProf?.full_name;
      let targetDiv = safeProf?.division || 'Publikasi dan Sosialisasi';

      if (!targetUserId) {
        const { data: authData } = await (supabase.from('authorized_members') as any)
          .select('*')
          .or(identityFilter(['npm', targetNpm], ['nim', targetNpm]))
          .maybeSingle();

        if (authData) {
          const safeAuth = sanitizeMemberIdentity(authData);
          throw new Error(`Anggota ${safeAuth.full_name} (${targetNpm}) belum mengaktifkan akun di SIMAK GENBI. Harap aktivasi akun terlebih dahulu.`);
        } else {
          throw new Error(`NPM "${targetNpm}" tidak ditemukan dalam daftar anggota resmi!`);
        }
      }

      // Catat presensi secara terpadu agar langsung tersinkronisasi ke kartu anggota & leaderboard
      await recordUnifiedAttendance({
        eventId: selectedEventForParticipants.id,
        userId: targetUserId,
        userFullName: targetName || 'Anggota GenBI',
        userNpm: targetNpm,
        userDivision: targetDiv,
        userRole: 'member',
        eventTitle: selectedEventForParticipants.title,
        eventPoints: selectedEventForParticipants.points || 100,
        eventCategory: selectedEventForParticipants.category,
        eventDate: selectedEventForParticipants.event_date,
        agendaCount: events.length,
        status: 'hadir',
        verified: true,
      });

      const newPart: EventParticipant = {
        id: 'att-' + Date.now(),
        user_id: targetUserId,
        status: 'hadir',
        verified: true,
        scanned_at: new Date().toISOString(),
        full_name: targetName || 'Anggota GenBI',
        npm: targetNpm,
        nim: targetNpm,
        division: targetDiv,
      };

      setParticipants([newPart, ...participants]);
      setShowManualAttendanceModal(false);
      setManualMemberNpm('');
      showToast(`Berhasil mencatat presensi manual untuk ${targetName}!`, 'success');
      loadAdminData();
      loadAdminData();
    } catch (err: any) {
      showToast(err.message || 'Gagal menambahkan presensi manual.', 'error');
    } finally {
      setIsSubmittingManualAtt(false);
    }
  };

  // Buka Modal Dispensasi Izin Langsung BPH
  const openDirectIzinModal = (presetEventId?: string) => {
    if (isKadiv) {
      showToast('Fitur dispensasi langsung hanya dapat diakses oleh BPH.', 'warning');
      return;
    }
    const initialEventId =
      presetEventId ||
      selectedEventForParticipants?.id ||
      events.find((ev) => ev.is_active)?.id ||
      events[0]?.id ||
      '';
    setDirectIzinEventId(initialEventId);
    setDirectIzinMemberId('');
    setDirectIzinMemberSearch('');
    setDirectIzinStatus('izin');
    setDirectIzinNote('');
    setShowDirectIzinModal(true);
  };

  // Simpan Dispensasi Izin / Sakit Langsung BPH
  const handleSubmitDirectIzin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isKadiv) {
      showToast('Fitur dispensasi langsung hanya dapat diakses oleh BPH.', 'warning');
      return;
    }
    if (!directIzinEventId) {
      showToast('Pilih agenda kegiatan terlebih dahulu.', 'warning');
      return;
    }
    if (!directIzinMemberId) {
      showToast('Pilih anggota yang akan diizinkan.', 'warning');
      return;
    }
    const cleanNote = directIzinNote.trim();
    if (cleanNote.length < 5) {
      showToast('Keterangan alasan wajib diisi secara jelas (minimal 5 karakter).', 'warning');
      return;
    }

    const targetEvent = events.find((ev) => ev.id === directIzinEventId);
    if (!targetEvent) {
      showToast('Agenda kegiatan tidak ditemukan.', 'error');
      return;
    }

    const targetMember = evaluations
      .filter((ev) => !isSuperAdminAccount(ev))
      .map((ev) => sanitizeMemberIdentity(ev))
      .find((ev) => ev.user_id === directIzinMemberId);
    if (!targetMember) {
      showToast('Data anggota tidak ditemukan. Muat ulang halaman lalu coba lagi.', 'error');
      return;
    }

    setIsSubmittingDirectIzin(true);
    try {
      const record = await recordBphDirectIzin({
        eventId: targetEvent.id,
        eventTitle: targetEvent.title,
        eventPoints: targetEvent.points || 100,
        eventCategory: targetEvent.category,
        eventDate: targetEvent.event_date,
        agendaCount: events.length,
        targetUserId: targetMember.user_id,
        targetNpm: targetMember.npm || targetMember.nim || '',
        targetFullName: targetMember.full_name,
        targetDivision: targetMember.division,
        targetRole: targetMember.role,
        status: directIzinStatus,
        note: cleanNote,
        grantedByName: user.fullName,
      });

      recordAuditLog({
        actorName: user.fullName,
        actorRole: 'BPH',
        actionType: 'IZIN_DIRECT',
        target: `${targetMember.full_name} (${targetMember.npm || targetMember.nim || '-'})`,
        description: `Memberikan ${directIzinStatus} langsung (Dispensasi BPH) untuk ${targetMember.full_name} pada agenda "${targetEvent.title}". Keterangan: ${cleanNote}`,
      });

      if (selectedEventForParticipants?.id === targetEvent.id) {
        setParticipants((prev) => {
          const exists = prev.some(
            (p) =>
              p.user_id === targetMember.user_id ||
              normalizeStudentId(p.npm || p.nim) === normalizeStudentId(targetMember.npm || targetMember.nim)
          );
          if (exists) return prev;
          return [
            {
              id: record.id,
              user_id: targetMember.user_id,
              status: record.status,
              verified: true,
              scanned_at: record.scanned_at,
              proof_url: record.proof_url,
              full_name: targetMember.full_name,
              npm: targetMember.npm || targetMember.nim || '-',
              nim: targetMember.npm || targetMember.nim || '-',
              division: targetMember.division,
            },
            ...prev,
          ];
        });
      }

      setShowDirectIzinModal(false);
      setDirectIzinMemberId('');
      setDirectIzinMemberSearch('');
      setDirectIzinNote('');
      showToast(
        `${directIzinStatus === 'sakit' ? 'Sakit' : 'Izin'} langsung untuk ${targetMember.full_name} berhasil dicatat (+${record.event_points} Poin) dan disinkronkan ke HP anggota.`,
        'success'
      );
      loadAdminData();
    } catch (err: any) {
      showToast(err?.message || 'Gagal mencatat dispensasi izin langsung.', 'error');
    } finally {
      setIsSubmittingDirectIzin(false);
    }
  };

  // Handler Scanner QR ID Card Anggota di Panel BPH (2 Arah / Anti Titip Absen)
  const stopBphScanner = async () => {
    if (bphScannerRef.current) {
      try {
        const state = bphScannerRef.current.getState();
        if (state === 2 || state === 3) {
          await bphScannerRef.current.stop();
        }
        bphScannerRef.current.clear();
      } catch {}
      bphScannerRef.current = null;
    }
    setBphScannerActive(false);
  };

  const handleProcessBphIdCardScan = async (rawDecoded: string) => {
    if (!activeQrEvent || isProcessingBphScanRef.current) return;
    const trimmed = String(rawDecoded || '').trim();
    if (!trimmed) return;

    const now = Date.now();
    if (lastBphScanRef.current.value === trimmed && now - lastBphScanRef.current.at < 3500) {
      return;
    }
    lastBphScanRef.current = { value: trimmed, at: now };
    isProcessingBphScanRef.current = true;

    try {
      let scannedUserId = '';
      let scannedNpm = '';
      let scannedDivision = '';

      if (trimmed.startsWith('GENBI-MEMBER:')) {
        const parts = trimmed.split(':');
        scannedUserId = parts[1] || '';
        scannedNpm = normalizeStudentId(parts[2] || '');
        scannedDivision = parts.slice(3).join(':') || '';
      } else {
        scannedNpm = normalizeStudentId(trimmed);
      }

      if (!scannedNpm && !scannedUserId) {
        setBphScanResult({
          type: 'error',
          message: 'QR tidak dikenali. Pastikan yang dipindai adalah QR pada Kartu ID Digital anggota GenBI.',
        });
        return;
      }

      // Cari identitas resmi anggota
      const matchedWl = whitelistMembers.find(
        (w) => normalizeStudentId(w.npm || w.nim) === scannedNpm
      );
      const matchedEval = evaluations.find(
        (ev) =>
          (scannedNpm && normalizeStudentId(ev.npm || ev.nim) === scannedNpm) ||
          (scannedUserId && ev.user_id === scannedUserId)
      );

      let resolvedUserId = scannedUserId || matchedEval?.user_id || '';
      let resolvedName = matchedWl?.full_name || matchedEval?.full_name || '';
      let resolvedNpm = scannedNpm || normalizeStudentId(matchedEval?.npm || matchedEval?.nim || '');
      let resolvedDiv = scannedDivision || matchedWl?.division || matchedEval?.division || 'Publikasi dan Sosialisasi';
      let resolvedRole = matchedWl?.role || 'member';

      if (!resolvedName || !resolvedUserId) {
        try {
          const { data: profData } = await supabase
            .from('profiles')
            .select('id, full_name, npm, nim, division, role')
            .or(resolvedNpm ? identityFilter(['npm', resolvedNpm], ['nim', resolvedNpm]) : identityFilter(['id', resolvedUserId]))
            .maybeSingle();
          if (profData) {
            const safeProf = sanitizeMemberIdentity(profData as any);
            resolvedUserId = safeProf.id || resolvedUserId;
            resolvedName = safeProf.full_name || resolvedName;
            resolvedNpm = normalizeStudentId(safeProf.npm || safeProf.nim || resolvedNpm);
            resolvedDiv = safeProf.division || resolvedDiv;
            resolvedRole = safeProf.role || resolvedRole;
          }
        } catch {}
      }

      const safeIdentity = sanitizeMemberIdentity({
        id: resolvedUserId || `member-${resolvedNpm}`,
        user_id: resolvedUserId || `member-${resolvedNpm}`,
        npm: resolvedNpm,
        nim: resolvedNpm,
        full_name: resolvedName || `Anggota (${resolvedNpm})`,
        division: resolvedDiv,
        role: resolvedRole,
      });

      const finalUserId = safeIdentity.user_id;
      const finalName = safeIdentity.full_name;
      const finalNpm = normalizeStudentId(safeIdentity.npm);

      if (!finalNpm) {
        setBphScanResult({
          type: 'error',
          message: 'Data NPM anggota tidak ditemukan di dalam QR Code.',
        });
        return;
      }

      // Cek duplikasi presensi secara ketat (in-memory session + localStorage + Supabase)
      const sessionScanKey = `${activeQrEvent.id}:${finalNpm}`;
      let alreadyAttended = scannedMemberEventsRef.current.has(sessionScanKey);

      if (!alreadyAttended) {
        try {
          const rawAll = localStorage.getItem('simak_all_attendances');
          if (rawAll) {
            const parsed = filterDeletedAttendances(JSON.parse(rawAll));
            alreadyAttended = parsed.some(
              (a: any) =>
                a.event_id === activeQrEvent.id &&
                (normalizeStudentId(a.npm || a.nim || a.member_npm) === finalNpm ||
                  (finalUserId && a.user_id === finalUserId))
            );
          }
          if (!alreadyAttended) {
            const checkKeys = [`simak_attendances_${finalNpm}`];
            if (finalUserId) checkKeys.push(`simak_attendances_${finalUserId}`);
            for (const ck of checkKeys) {
              const rawU = localStorage.getItem(ck);
              if (rawU && filterDeletedAttendances(JSON.parse(rawU)).some((a: any) => a.event_id === activeQrEvent.id)) {
                alreadyAttended = true;
                break;
              }
            }
          }
        } catch {}
      }

      if (!alreadyAttended && finalUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(finalUserId)) {
        try {
          const { data: existingSupa } = await supabase
            .from('attendances')
            .select('id')
            .eq('event_id', activeQrEvent.id)
            .eq('user_id', finalUserId)
            .maybeSingle();
          if (existingSupa) alreadyAttended = true;
        } catch {}
      }

      if (alreadyAttended) {
        scannedMemberEventsRef.current.add(sessionScanKey);
        setBphScanResult({
          type: 'info',
          message: `${finalName} (${finalNpm}) sudah tercatat hadir di kegiatan ini.`,
        });
        return;
      }

      // Kunci di memory SEBELUM await agar frame kamera berikutnya tidak bisa masuk ganda
      scannedMemberEventsRef.current.add(sessionScanKey);

      await recordUnifiedAttendance({
        eventId: activeQrEvent.id,
        userId: finalUserId,
        userFullName: finalName,
        userNpm: finalNpm,
        userDivision: safeIdentity.division,
        userRole: safeIdentity.role,
        eventTitle: activeQrEvent.title,
        eventPoints: activeQrEvent.points || 100,
        eventCategory: activeQrEvent.category,
        eventDate: activeQrEvent.event_date,
        agendaCount: events.length,
        status: 'hadir',
        verified: true,
      });

      setBphScanResult({
        type: 'success',
        message: `${finalName} (${finalNpm}) berhasil dicatat hadir (+${activeQrEvent.points || 100} Poin)!`,
      });
      showToast(`Presensi ${finalName} tercatat (+${activeQrEvent.points || 100} Poin)`, 'success');
      loadAdminData();
    } catch (err: any) {
      setBphScanResult({
        type: 'error',
        message: err?.message || 'Gagal mencatat presensi dari ID Card.',
      });
    } finally {
      setTimeout(() => {
        isProcessingBphScanRef.current = false;
      }, 1800);
    }
  };

  processBphScanLatestRef.current = handleProcessBphIdCardScan;

  const handleBphScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsScanningBphImage(true);
    setBphScanResult(null);
    try {
      const html5QrCode = new Html5Qrcode('bph-id-qr-file-temp');
      const decodedText = await html5QrCode.scanFile(file, true);
      html5QrCode.clear();
      await handleProcessBphIdCardScan(decodedText);
    } catch {
      setBphScanResult({
        type: 'error',
        message: 'QR Code ID Card tidak terbaca di gambar tersebut. Pastikan QR terlihat jelas.',
      });
    } finally {
      setIsScanningBphImage(false);
    }
  };

  useEffect(() => {
    if (!showQrModal || qrModalMode !== 'scan-id' || !activeQrEvent) {
      stopBphScanner();
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      await stopBphScanner();
      const container = document.getElementById('bph-id-qr-reader');
      if (!container) return;

      try {
        const html5QrCode = new Html5Qrcode('bph-id-qr-reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        bphScannerRef.current = html5QrCode;
        const scanConfig = {
          fps: 15,
          qrbox: (viewWidth: number, viewHeight: number) => {
            const edge = Math.min(viewWidth, viewHeight);
            const size = Math.max(160, Math.floor(edge * 0.72));
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
        };

        try {
          await html5QrCode.start(
            { facingMode: bphCameraFacing },
            scanConfig,
            (decodedText) => {
              processBphScanLatestRef.current(decodedText);
            },
            () => {}
          );
        } catch {
          const cameras = await Html5Qrcode.getCameras();
          if (cameras && cameras.length > 0) {
            const chosenCam =
              bphCameraFacing === 'environment'
                ? cameras.find((c) => /back|rear|environment/i.test(c.label)) || cameras[cameras.length - 1]
                : cameras.find((c) => /front|user/i.test(c.label)) || cameras[0];
            await html5QrCode.start(
              chosenCam.id,
              scanConfig,
              (decodedText) => {
                processBphScanLatestRef.current(decodedText);
              },
              () => {}
            );
          } else {
            throw new Error('Kamera tidak ditemukan');
          }
        }
        if (!cancelled) setBphScannerActive(true);
      } catch {
        if (!cancelled) {
          setBphScannerActive(false);
          setBphScanResult({
            type: 'error',
            message: 'Kamera tidak dapat diakses. Izinkan akses kamera di browser atau gunakan tombol Pilih Foto ID Card.',
          });
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopBphScanner();
    };
  }, [showQrModal, qrModalMode, bphCameraFacing, activeQrEvent?.id]);

  // Share Agenda ke WhatsApp Broadcast Resmi
  const handleShareWhatsApp = (ev: EventType) => {
    const dateFormatted = formatDateTimeWIB(ev.event_date);
    const baseLocation = ev.location_name || 'Kampus Universitas Majalengka';
    const locationText = ev.require_location
      ? `${baseLocation} (Wajib Presensi GPS di Lokasi)`
      : baseLocation;

    const text = `📢 *PENGUMUMAN KEGIATAN GENBI UNMA* 📢\n\n📌 *Acara*: ${ev.title}\n📂 *Kategori*: ${ev.category}\n🕒 *Waktu*: ${dateFormatted}\n📍 *Lokasi*: ${locationText}\n🎖️ *Bobot Poin*: +${ev.points} Poin Keaktifan\n🔑 *Kode Token Presensi*: ${ev.qr_token}\n\nMohon seluruh rekan-rekan penerima beasiswa Bank Indonesia hadir tepat waktu dan mengisi presensi via SIMAK GENBI:\n👉 ${window.location.origin}\n\n#GenBIUNMA #EnergiUntukNegeri #BankIndonesia`;

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
  };

  // Setujui Izin / Delegasi dengan Broadcast Realtime ke HP Anggota
  const handleApproveIzin = async (id: string, isDelegasi = false) => {
    const delegasiPts = getPointSettings().delegasiPoints;
    if (user.id.startsWith('demo-') || id.startsWith('delegasi-') || id.startsWith('izin-')) {
      await approveAttendanceSync(id, isDelegasi);
      setPendingIzin(pendingIzin.filter((p) => p.id !== id));
      showToast(
        isDelegasi
          ? `Tugas delegasi BI disetujui (+${delegasiPts} Poin ditambahkan & disiarkan realtime ke HP anggota)!`
          : 'Dispensasi izin disetujui (Disiarkan realtime ke HP anggota)!',
        'success'
      );
      loadAdminData();
      return;
    }

    try {
      const { data, error } = await supabase.from('attendances')
        .update({ verified: true })
        .eq('id', id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Pengajuan tidak ditemukan atau tidak dapat diperbarui.');
      await approveAttendanceSync(id, isDelegasi);
      setPendingIzin(pendingIzin.filter((p) => p.id !== id));
      const approvedTarget = pendingIzin.find((p) => p.id === id);
      recordAuditLog({
        actorName: user.fullName,
        actorRole: 'BPH',
        actionType: isDelegasi ? 'DELEGASI_APPROVE' : 'IZIN_APPROVE',
        target: approvedTarget?.member_name || id,
        description: isDelegasi
          ? `Menyetujui tugas delegasi Bank Indonesia untuk ${approvedTarget?.member_name || id} (+${delegasiPts} Poin).`
          : `Menyetujui dispensasi izin kegiatan untuk ${approvedTarget?.member_name || id}.`,
      });

      showToast(
        isDelegasi
          ? `Tugas delegasi Bank Indonesia resmi disetujui (+${delegasiPts} Poin ditambahkan & disiarkan realtime ke HP anggota)!`
          : 'Permohonan izin resmi disetujui & disinkronkan ke HP anggota.',
        'success'
      );
      loadAdminData();
    } catch (err: any) {
      showToast('Gagal memverifikasi izin: ' + err.message, 'error');
    }
  };

  // Tolak Izin dengan Catatan Alasan dari BPH
  const handleRejectIzin = async () => {
    if (!rejectAttendanceId) return;
    if (!rejectionReason.trim()) {
      showToast('Berikan alasan penolakan izin (contoh: surat tidak valid / tidak ada tanda tangan dokter).', 'warning');
      return;
    }

    if (user.id.startsWith('demo-')) {
      setPendingIzin(pendingIzin.filter((p) => p.id !== rejectAttendanceId));
      setRejectAttendanceId(null);
      setRejectionReason('');
      showToast('Pengajuan izin ditolak dan dicatat.', 'info');
      return;
    }

    setIsSubmittingRejection(true);
    try {
      await (supabase.from('attendances') as any)
        .update({
          status: 'alfa',
          verified: false,
          rejection_reason: rejectionReason.trim(),
        })
        .eq('id', rejectAttendanceId);

      setPendingIzin(pendingIzin.filter((p) => p.id !== rejectAttendanceId));
      setRejectAttendanceId(null);
      setRejectionReason('');
      showToast('Pengajuan izin ditolak. Status kehadiran diubah menjadi Alfa.', 'warning');
      loadAdminData();
    } catch (err: any) {
      showToast('Gagal menolak izin: ' + err.message, 'error');
    } finally {
      setIsSubmittingRejection(false);
    }
  };

  // Export LPJ Excel (.xlsx) 4 Sheet persis sesuai Template BPH (KEAKTIFAN, DELEGASI, SELURUH, RANKING)
  const handleExportLPJExcel = async () => {
    if (scopedEvaluations.length === 0) {
      showToast('Tidak ada data rekap untuk diekspor.', 'warning');
      return;
    }
    try {
      const { exportLpjExcelWorkbook } = await import('../lib/lpjExport');
      const fileName = exportLpjExcelWorkbook({
        evaluations: scopedEvaluations,
        events,
        periodLabel: selectedSemester || '2026/2027 Ganjil',
      });
      showToast(`Berhasil mengekspor ${fileName} (4 Sheet: KEAKTIFAN, DELEGASI, SELURUH, RANKING)!`, 'success');
    } catch (err: any) {
      showToast('Gagal mengekspor Excel: ' + (err?.message || 'Error'), 'error');
    }
  };

  const scopedEvaluations = evaluations
    .filter((ev) => !isSuperAdminAccount(ev))
    .map((ev) => sanitizeMemberIdentity(ev))
    .filter((ev) => !isKadiv || ev.division === user.division)
    .sort(compareEvaluationRanking);

  const directIzinSearchQuery = directIzinMemberSearch.trim().toLowerCase();
  const directIzinMembers = scopedEvaluations
    .filter((m) => {
      if (!directIzinSearchQuery) return true;
      const studentId = String(m.npm || m.nim || '').toLowerCase();
      return (
        m.full_name.toLowerCase().includes(directIzinSearchQuery) ||
        studentId.includes(directIzinSearchQuery) ||
        String(m.division || '').toLowerCase().includes(directIzinSearchQuery) ||
        String(m.jabatan || '').toLowerCase().includes(directIzinSearchQuery)
      );
    })
    .slice()
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'id'));
  const directIzinSelectedMember =
    scopedEvaluations.find((m) => m.user_id === directIzinMemberId) || null;
  const directIzinPoints = getPointSettings().izinSakitPoints ?? 30;

  const filteredEvaluations = scopedEvaluations
    .filter((ev) => {
      const studentId = ev.npm || ev.nim || '';
      const matchesSearch =
        ev.full_name.toLowerCase().includes(searchMember.toLowerCase()) ||
        studentId.toLowerCase().includes(searchMember.toLowerCase()) ||
        ev.division.toLowerCase().includes(searchMember.toLowerCase());

      const matchesDivision =
        selectedDivisionFilter === 'Semua' || ev.division === selectedDivisionFilter;

      return matchesSearch && matchesDivision;
    });

  const totalAgendaPages = Math.max(1, Math.ceil(events.length / AGENDA_PAGE_SIZE));
  const safeAgendaPage = Math.min(agendaPage, totalAgendaPages);
  const paginatedEvents = events.slice(
    (safeAgendaPage - 1) * AGENDA_PAGE_SIZE,
    safeAgendaPage * AGENDA_PAGE_SIZE
  );

  const totalPendingPages = Math.max(1, Math.ceil(pendingIzin.length / VERIFICATION_PAGE_SIZE));
  const safePendingPage = Math.min(pendingPage, totalPendingPages);
  const paginatedPendingIzin = pendingIzin.slice(
    (safePendingPage - 1) * VERIFICATION_PAGE_SIZE,
    safePendingPage * VERIFICATION_PAGE_SIZE
  );

  const totalRekapPages = Math.max(1, Math.ceil(filteredEvaluations.length / MEMBER_PAGE_SIZE));
  const safeRekapPage = Math.min(rekapPage, totalRekapPages);
  const paginatedRekapEvaluations = filteredEvaluations.slice(
    (safeRekapPage - 1) * MEMBER_PAGE_SIZE,
    safeRekapPage * MEMBER_PAGE_SIZE
  );

  const totalLeaderboardPages = Math.max(
    1,
    Math.ceil(filteredEvaluations.length / MEMBER_PAGE_SIZE)
  );
  const safeLeaderboardPage = Math.min(leaderboardPage, totalLeaderboardPages);
  const paginatedLeaderboardEvaluations = filteredEvaluations.slice(
    (safeLeaderboardPage - 1) * MEMBER_PAGE_SIZE,
    safeLeaderboardPage * MEMBER_PAGE_SIZE
  );

  const totalWhitelistPages = Math.max(1, Math.ceil(whitelistMembers.length / MEMBER_PAGE_SIZE));
  const safeWhitelistPage = Math.min(whitelistPage, totalWhitelistPages);
  const paginatedWhitelistMembers = whitelistMembers.slice(
    (safeWhitelistPage - 1) * MEMBER_PAGE_SIZE,
    safeWhitelistPage * MEMBER_PAGE_SIZE
  );

  useEffect(() => {
    setAgendaPage(1);
  }, [events.length]);

  useEffect(() => {
    if (agendaPage > totalAgendaPages) setAgendaPage(totalAgendaPages);
  }, [agendaPage, totalAgendaPages]);

  useEffect(() => {
    if (pendingPage > totalPendingPages) setPendingPage(totalPendingPages);
  }, [pendingPage, totalPendingPages]);

  useEffect(() => {
    setRekapPage(1);
    setLeaderboardPage(1);
  }, [searchMember, selectedDivisionFilter]);

  useEffect(() => {
    if (rekapPage > totalRekapPages) setRekapPage(totalRekapPages);
  }, [rekapPage, totalRekapPages]);

  useEffect(() => {
    if (leaderboardPage > totalLeaderboardPages) setLeaderboardPage(totalLeaderboardPages);
  }, [leaderboardPage, totalLeaderboardPages]);

  useEffect(() => {
    if (whitelistPage > totalWhitelistPages) setWhitelistPage(totalWhitelistPages);
  }, [whitelistPage, totalWhitelistPages]);

  const activeEventsCount = events.filter((e) => e.is_active).length;

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-800 flex flex-col items-center relative overflow-x-hidden md:pb-0">
      {/* Floating Toast Notification (Hijau = Sukses, Merah = Gagal/Error, Kuning = Info/Peringatan) */}
      {toast && (
        <div
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-2xl backdrop-blur-md border flex items-center gap-2.5 text-xs font-bold animate-in slide-in-from-top-4 duration-300 ${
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

      <div className="w-full min-h-screen flex flex-col">
        {/* Sticky Header BPH */}
        <header className="sticky top-0 z-30 w-full px-3 sm:px-8 py-2.5 sm:py-4 bg-white/95 backdrop-blur-xl border-b border-slate-200/80 shadow-xs">
          <div className="w-full max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-white p-1 shadow-xs border border-slate-200 flex items-center justify-center shrink-0">
              <img
                src="/logo-genbi.png"
                alt="Logo GenBI UNMA"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="font-extrabold text-sm sm:text-lg tracking-tight text-slate-900">SIMAK</span>
                <span className="font-extrabold text-sm sm:text-lg tracking-tight text-blue-600">
                  GENBI
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md font-bold text-[9px] sm:text-[10px] tracking-wider border ${
                    isKadiv
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}
                >
                  {roleBadgeLabel}
                </span>
              </div>
              <p className="text-[9px] sm:text-[10px] text-slate-400 font-bold tracking-wider uppercase leading-none hidden xs:block">
                Komisariat UNMA &bull; KPw BI Cirebon
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            {/* Tombol Lonceng Notifikasi PWA */}
            <button
              onClick={handleTogglePushNotification}
              className={`p-2 sm:px-3 sm:py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                isPushEnabled
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border-slate-200'
              }`}
              title={isPushEnabled ? 'Notifikasi PWA Aktif (Klik untuk kirim tes)' : 'Aktifkan Pengingat Notifikasi Presensi'}
            >
              <Bell className={`w-3.5 h-3.5 ${isPushEnabled ? 'text-emerald-600' : 'text-slate-500'}`} />
              <span className="hidden md:inline">{isPushEnabled ? 'Notifikasi Aktif' : 'Notifikasi'}</span>
            </button>

            {onSwitchToMemberView && (
              <button
                onClick={onSwitchToMemberView}
                className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                title="Lihat Tampilan Anggota"
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">Tampilan Anggota</span>
              </button>
            )}
            <div className="hidden lg:flex flex-col text-right">
              <span className="text-xs font-bold text-slate-800">{user.fullName}</span>
              <span className="text-[10px] text-slate-400 font-medium">{roleSubLabel}</span>
            </div>
            <button
              onClick={onLogout}
              className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
              title="Keluar"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
          </div>
        </header>

        {/* Content Body */}
        <main className="w-full max-w-7xl mx-auto flex-1 p-4 sm:p-6 lg:p-8 pb-10 space-y-6">
          {/* Header KPI Stats Banner */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            <div className="p-4 sm:p-5 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-xs flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100">
                <Calendar className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Total Agenda
                </span>
                <span className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight">
                  {events.length}
                </span>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-xs flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100">
                <QrCode className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">
                  Sesi Terbuka
                </span>
                <span className="text-2xl sm:text-3xl font-black text-emerald-600 leading-tight">
                  {activeEventsCount}
                </span>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-xs flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider block">
                  {isKadiv ? 'Anggota Divisi' : 'Anggota Terdaftar'}
                </span>
                <span className="text-2xl sm:text-3xl font-black text-indigo-900 leading-tight">
                  {scopedEvaluations.length}
                </span>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-xs flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider block">
                  Verifikasi Tertunda
                </span>
                <span className="text-2xl sm:text-3xl font-black text-amber-600 leading-tight">
                  {pendingIzin.length}
                </span>
              </div>
            </div>
          </div>

          {/* Bar Periode Kepengurusan & Arsip Multi-Semester (Responsive Mobile) */}
          <div className="p-3 sm:p-4 bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-xs space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4">
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <div className="flex items-center gap-1.5 text-slate-700 font-extrabold text-xs">
                <CalendarDays className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="uppercase text-[10px] sm:text-xs tracking-wider text-slate-500 sm:text-slate-700 font-black">
                  Periode Kepengurusan:
                </span>
              </div>
              
              {/* Badge Status di Mobile */}
              <div className="sm:hidden">
                {(() => {
                  const matched = academicPeriods.find((p) => p.name === selectedSemester);
                  const isCurrentActive = matched ? matched.isActive : selectedSemester.includes('Aktif');
                  const label = matched?.statusLabel || (isCurrentActive ? 'Aktif' : 'Masa yang akan datang');
                  return (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                        isCurrentActive
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {label}
                    </span>
                  );
                })()}
              </div>
            </div>

            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <select
                value={selectedSemester}
                onChange={(e) => setSelectedSemester(e.target.value)}
                className="w-full sm:w-auto px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/30 cursor-pointer shadow-xs"
              >
                {academicPeriods.map((p) => {
                  const cleanName = p.name.replace(/\bT\.?A\.?\s*/gi, '').trim();
                  return (
                    <option key={p.id} value={p.name}>
                      {cleanName} {p.isActive ? '(Periode Aktif)' : `(${p.statusLabel || 'Masa yang akan datang'})`}
                    </option>
                  );
                })}
              </select>

              {/* Badge Status di Desktop */}
              <div className="hidden sm:block shrink-0">
                {(() => {
                  const matched = academicPeriods.find((p) => p.name === selectedSemester);
                  const isCurrentActive = matched ? matched.isActive : selectedSemester.includes('Aktif');
                  const label = matched?.statusLabel || (isCurrentActive ? 'Kepengurusan Aktif' : 'Masa yang akan datang');
                  return (
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                        isCurrentActive
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {label}
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Banner Peringatan Saat Meninjau Periode Non-Aktif / Masa Datang */}
          {(() => {
            const matched = academicPeriods.find((p) => p.name === selectedSemester);
            const isCurrentActive = matched ? matched.isActive : selectedSemester.includes('Aktif');
            if (!isCurrentActive) {
              const label = matched?.statusLabel || 'Masa yang akan datang';
              return (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-300 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
                  <div className="flex items-center gap-2 font-bold">
                    <CalendarDays className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Anda sedang meninjau kepengurusan {selectedSemester} ({label}).</span>
                  </div>
                  <button
                    onClick={() => {
                      const act = academicPeriods.find((p) => p.isActive);
                      if (act) setSelectedSemester(act.name);
                    }}
                    className="self-start sm:self-center px-3 py-1 rounded-xl bg-amber-200 hover:bg-amber-300 text-amber-950 font-black text-[11px] transition cursor-pointer shrink-0"
                  >
                    Kembali ke Periode Aktif
                  </button>
                </div>
              );
            }
            return null;
          })()}

          {/* Navigation Tab */}
          <div className="hidden p-1 bg-white/90 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-xs gap-1 md:flex">
            <button
              onClick={() => setActiveTab('events')}
              className={`flex-1 min-w-[130px] py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeTab === 'events'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Agenda & Sesi ({events.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('verification')}
              className={`flex-1 min-w-[140px] py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeTab === 'verification'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Verifikasi & Rekap</span>
              {pendingIzin.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                  {pendingIzin.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('leaderboard')}
              className={`flex-1 min-w-[150px] py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeTab === 'leaderboard'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Leaderboard & Peringkat</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('whitelist');
                loadWhitelistMembers();
              }}
              className={`flex-1 min-w-[150px] py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeTab === 'whitelist'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>{isKadiv ? `Anggota ${user.division}` : 'Whitelist SK Anggota'} ({whitelistMembers.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('mubes-awards')}
              className={`flex-1 min-w-[150px] py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                activeTab === 'mubes-awards'
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-md shadow-amber-500/20'
                  : 'text-amber-800 bg-amber-50 hover:bg-amber-100'
              }`}
            >
              <span>Reward Mubes</span>
            </button>
          </div>

          {/* TAB 1: AGENDA & KONTROL SESI PRESENSI */}
          {activeTab === 'events' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                    {isKadiv ? 'Agenda Kegiatan & Sesi Presensi' : 'Kontrol Sesi Presensi Agenda Kegiatan'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isKadiv
                      ? 'Pantau agenda, sesi presensi, dan daftar peserta. Pengelolaan agenda tetap dilakukan oleh BPH.'
                      : 'Kunci sesi presensi jika rapat/kegiatan sudah selesai agar token tidak disalahgunakan.'}
                  </p>
                </div>
                {!isKadiv && (
                <button
                  onClick={() => {
                    setNewPoints(getPointSettings().defaultEventPoints);
                    generateRandomToken();
                    setShowCreateModal(true);
                  }}
                  className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-md shadow-blue-600/25 flex items-center gap-1.5 transition cursor-pointer self-start sm:self-center"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Acara Baru</span>
                </button>
                )}
              </div>

              {/* Event Cards atau Empty State Bersih */}
              {events.length === 0 ? (
                <div className="p-10 rounded-[28px] bg-white/80 backdrop-blur-md border border-dashed border-slate-200 text-center space-y-2.5">
                  <CalendarDays className="w-12 h-12 text-slate-300 mx-auto" />
                  <h4 className="text-base font-bold text-slate-700">Belum ada agenda kegiatan dibuat</h4>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    {isKadiv
                      ? 'Belum ada agenda kegiatan yang tersedia untuk dipantau saat ini.'
                      : 'Klik tombol "Tambah Acara Baru" di atas untuk membuat sesi kegiatan dan menghasilkan token presensi QR resmi.'}
                  </p>
                </div>
              ) : (
                <>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4.5">
                  {paginatedEvents.map((ev) => {
                    const badgeColor =
                      ev.category === 'Wajib'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : ev.category === 'Proker'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200';

                    const eventDateStr = formatDateTimeWIB(ev.event_date);
                    const isBphAttended = bphAttendedEventIds.includes(ev.id);

                    return (
                      <div
                        key={ev.id}
                        className={`p-5 rounded-[28px] bg-white/95 backdrop-blur-md border ring-1 shadow-xs transition-all flex flex-col justify-between space-y-4 ${
                          ev.is_active
                            ? 'border-slate-200/80 ring-slate-900/5 hover:shadow-md'
                            : 'border-slate-200 ring-slate-200/50 opacity-80 bg-slate-100/50'
                        }`}
                      >
                        {/* 1. Header & Isi Konten Agenda */}
                        <div className="space-y-3">
                          <div className="flex justify-between items-center gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black border ${badgeColor}`}>
                                {ev.category}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                                  ev.is_active
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-500 border-slate-200'
                                }`}
                              >
                                {ev.is_active ? '● Sesi Terbuka' : '○ Sesi Terkunci'}
                              </span>
                            </div>

                            <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-black shrink-0">
                              +{ev.points} Poin
                            </span>
                          </div>

                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                            {ev.title}
                          </h3>

                          <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{eventDateStr}</span>
                          </div>

                          {/* Banner Status Presensi Mandiri BPH */}
                          {!isKadiv && ev.is_active && (
                            isBphAttended ? (
                              <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-bold">
                                <span className="flex items-center gap-1.5">
                                  <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Presensi BPH Anda Tercatat</span>
                                </span>
                                <span className="text-[10px] font-black font-mono text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                                  +{ev.points} P
                                </span>
                              </div>
                            ) : (
                              <button
                                onClick={() => handleSelfAttendanceBph(ev)}
                                disabled={isSubmittingBphAtt}
                                className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold transition cursor-pointer shadow-xs active:scale-[0.99] disabled:opacity-50"
                                title="Catat kehadiran mandiri Anda sebagai BPH untuk agenda ini"
                              >
                                <span className="flex items-center gap-1.5">
                                  <UserCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>Presensi Mandiri BPH</span>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-black">
                                  +Catat Hadir
                                </span>
                              </button>
                            )
                          )}
                        </div>

                        {/* 2. Footer Aksi Kartu: 2 Baris Presisi & Simetris */}
                        <div className="pt-3 border-t border-slate-100 space-y-2.5">
                          {/* Baris 1: Token QR & Toolbar Icon Sekunder */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[11px] font-mono font-black text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 shrink-0">
                              {ev.qr_token}
                            </div>

                            {/* Toolbar Icon (Gembok, Share WA, Edit, Hapus) */}
                            {!isKadiv && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => handleToggleEventActive(ev.id, ev.is_active)}
                                className={`p-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                  ev.is_active
                                    ? 'bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                }`}
                                title={ev.is_active ? 'Kunci sesi presensi' : 'Buka sesi presensi'}
                              >
                                {ev.is_active ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                              </button>

                              <button
                                onClick={() => handleShareWhatsApp(ev)}
                                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer"
                                title="Bagikan pengumuman ke WhatsApp Grup"
                              >
                                <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                              </button>

                              <button
                                onClick={() => handleOpenEditEvent(ev)}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition cursor-pointer"
                                title="Edit rincian agenda"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>

                              <button
                                onClick={() => handleDeleteEvent(ev.id, ev.title)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition cursor-pointer"
                                title="Hapus agenda ini"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            )}
                          </div>

                          {/* Baris 2: Dua Tombol Aksi Utama (Peserta & Tampilkan QR) 50:50 */}
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              onClick={() => handleOpenParticipants(ev)}
                              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-slate-200 transition cursor-pointer"
                              title="Lihat daftar presensi kegiatan ini"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-500" />
                              <span>Peserta</span>
                            </button>

                            <button
                              onClick={() => {
                                setActiveQrEvent(ev);
                                setIsProjectorMode(false);
                                setShowQrModal(true);
                              }}
                              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-xs transition cursor-pointer active:scale-[0.98]"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>Tampilkan QR</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <PaginationControls
                  page={safeAgendaPage}
                  totalPages={totalAgendaPages}
                  onPageChange={setAgendaPage}
                  className="mt-3"
                />
                </>
              )}
            </div>
          )}

          {/* TAB 2: VERIFIKASI IZIN & REKAP KEAKTIFAN */}
          {activeTab === 'verification' && (
            <div className="space-y-6">
              {/* Seksi Verifikasi Izin & Tugas Delegasi BI */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-blue-600" />
                    <span>Pengajuan Izin & Delegasi Menunggu Verifikasi ({pendingIzin.length})</span>
                  </h3>
                  {!isKadiv && (
                    <button
                      type="button"
                      onClick={() => openDirectIzinModal()}
                      className="self-start sm:self-center px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-emerald-600/20 transition cursor-pointer"
                      title="Izinkan anggota yang berhalangan hadir secara langsung tanpa pengajuan mandiri"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Izinkan Langsung (BPH)</span>
                    </button>
                  )}
                </div>

                {pendingIzin.length === 0 ? (
                  <div className="p-8 rounded-[24px] bg-white/70 border border-dashed border-slate-200 text-center text-xs text-slate-400">
                    Tidak ada permohonan izin atau presensi delegasi yang sedang menunggu verifikasi.
                    {!isKadiv && (
                      <span className="block mt-1 text-slate-500">
                        Ada anggota berhalangan hadir? Gunakan tombol Izinkan Langsung (BPH).
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {paginatedPendingIzin.map((izin) => {
                      const isDelegasi = Boolean(izin.isDelegasi || izin.status === 'delegasi');
                      return (
                        <div
                          key={izin.id}
                          className={`p-4 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
                            isDelegasi
                              ? 'bg-gradient-to-r from-amber-50/70 via-purple-50/40 to-white border-amber-300 ring-1 ring-amber-400/20'
                              : 'bg-white/95 border-amber-200/90'
                          }`}
                        >
                          <div className="space-y-1.5 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {isDelegasi ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 font-black text-[10px] tracking-wide uppercase shadow-xs">
                                  <span>⭐</span>
                                  <span>TUGAS DELEGASI BI (Wilayah 9 & 10)</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-900 font-bold text-[10px]">
                                  <span>Dispensasi Izin</span>
                                </span>
                              )}
                              <span className="text-xs font-black text-slate-900">
                                {izin.member_name}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                ({izin.member_npm || izin.member_nim})
                              </span>
                            </div>

                            <p className="text-xs font-semibold text-slate-700">
                              {isDelegasi ? (
                                <>
                                  <span className="text-slate-500 font-normal">Agenda: </span>
                                  <span className="text-purple-900 font-bold">
                                    {izin.delegasiData?.title || izin.event_title}
                                  </span>
                                  {izin.delegasiData?.city && (
                                    <span className="ml-1 text-[11px] text-amber-800 font-bold">
                                      &bull; Lokasi: {izin.delegasiData.city}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <>
                                  <span className="text-slate-500 font-normal">Agenda: </span>
                                  {izin.event_title}
                                </>
                              )}
                            </p>

                            {/* Catatan / Keterangan Penugasan */}
                            {izin.delegasiData?.note && (
                              <p className="text-[11px] text-slate-600 bg-white/70 p-2 rounded-xl border border-slate-200/60">
                                <span className="font-bold text-slate-700">Uraian Tugas: </span>
                                {izin.delegasiData.note}
                              </p>
                            )}

                            {/* Baris Lokasi GPS & Bukti Google Drive */}
                            <div className="flex flex-wrap items-center gap-3 pt-0.5">
                              {izin.proof_url && (
                                <a
                                  href={izin.proof_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200/60"
                                >
                                  <span>Lihat Bukti</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}

                              {izin.user_lat && izin.user_lng && (
                                <a
                                  href={`https://www.google.com/maps?q=${izin.user_lat},${izin.user_lng}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 hover:underline bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200/60"
                                >
                                  <MapPin className="w-3 h-3 shrink-0" />
                                  <span>GPS: {izin.user_lat.toFixed(4)}, {izin.user_lng.toFixed(4)}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                            <button
                              onClick={() => handleDeleteIzin(izin.id, izin.member_name)}
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer"
                              title="Hapus permohonan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              onClick={() => {
                                setRejectAttendanceId(izin.id);
                                setRejectionReason('');
                              }}
                              className="flex items-center gap-1 px-3 py-2 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 rounded-xl text-xs font-bold transition cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Tolak</span>
                            </button>

                            <button
                              onClick={() => handleApproveIzin(izin.id, isDelegasi)}
                              className={`px-4 py-2 rounded-xl text-xs font-black shadow-sm flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98] ${
                                isDelegasi
                                  ? 'bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 text-slate-950 hover:from-amber-500 hover:to-yellow-600 shadow-amber-500/20'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              {isDelegasi ? <Award className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />}
                              <span>
                                {isDelegasi
                                  ? `Setujui Delegasi (+${getPointSettings().delegasiPoints} P)`
                                  : 'Setujui Izin'}
                              </span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    <PaginationControls
                      page={safePendingPage}
                      totalPages={totalPendingPages}
                      onPageChange={setPendingPage}
                    />
                  </div>
                )}
              </div>

              {/* Seksi Rekap Keaktifan Seluruh Anggota */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-blue-600" />
                      <span>
                        Rekap Keaktifan {isKadiv ? `Anggota ${user.division}` : 'Anggota'} ({scopedEvaluations.length})
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isKadiv
                        ? `Evaluasi otomatis anggota divisi ${user.division}`
                        : 'Evaluasi otomatis dari seluruh presensi agenda & proker'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Filter Divisi */}
                    <div className="flex items-center gap-1">
                      <Filter className="w-3.5 h-3.5 text-slate-400" />
                      {isKadiv ? (
                        <span className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700">
                          Divisi {user.division}
                        </span>
                      ) : (
                        <select
                          value={selectedDivisionFilter}
                          onChange={(e) => setSelectedDivisionFilter(e.target.value)}
                          className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                        >
                          {ALL_DIVISIONS.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                      <input
                        type="text"
                        value={searchMember}
                        onChange={(e) => setSearchMember(e.target.value)}
                        placeholder="Cari nama/NPM..."
                        className="pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                      />
                    </div>

                    <button
                      onClick={handleExportLPJExcel}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                      title="Export Workbook Excel (.xlsx) 4 Sheet sesuai Template BPH"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Export Excel (.xlsx)</span>
                    </button>
                  </div>
                </div>

                {/* Tabel Rekap atau Empty State */}
                {scopedEvaluations.length === 0 ? (
                  <div className="p-8 rounded-[24px] border border-dashed border-slate-200 bg-white/70 text-center text-xs text-slate-400">
                    Belum ada anggota terdaftar di sistem SIMAK GENBI.
                  </div>
                ) : (
                  <>
                  <div className="overflow-x-auto rounded-[24px] border border-slate-200/80 bg-white/95 shadow-xs">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50/90 text-slate-500 border-b border-slate-200">
                          <th className="py-3 px-2.5 font-bold text-center">Rank</th>
                          <th className="py-3 px-3.5 font-bold">Anggota</th>
                          <th className="py-3 px-3 font-bold">Divisi</th>
                          <th className="py-3 px-2.5 font-bold text-center">Hadir</th>
                          <th className="py-3 px-2.5 font-bold text-center">Izin</th>
                          <th className="py-3 px-2.5 font-bold text-center">Sakit</th>
                          <th className="py-3 px-2.5 font-bold text-center">Delegasi</th>
                          <th className="py-3 px-2.5 font-bold text-center">Keaktifan</th>
                          <th className="py-3 px-3 font-bold text-right">Total</th>
                          <th className="py-3 px-3.5 font-bold text-center">Predikat</th>
                          <th className="py-3 px-3 font-bold text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {paginatedRekapEvaluations.map((rawM, rowIdx) => {
                          const m = sanitizeMemberIdentity(rawM);
                          const rosterMeta = DEFAULT_ROSTER_60.find(
                            (r) => r.npm === normalizeStudentId(m.npm || m.nim)
                          );
                          const memberProdi = m.study_program || rosterMeta?.study_program;
                          const memberSem = m.semester ?? rosterMeta?.semester;
                          const memberPen = m.penerimaan ?? rosterMeta?.penerimaan;
                          const predColor =
                            m.predicate === 'Sangat Aktif'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : m.predicate === 'Aktif'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : m.predicate === 'Perlu Pembinaan'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200';

                          return (
                            <tr key={m.user_id} className="hover:bg-slate-50/70 transition">
                              <td className="py-2.5 px-2.5 text-center font-black text-slate-500">
                                #{(safeRekapPage - 1) * MEMBER_PAGE_SIZE + rowIdx + 1}
                              </td>
                              <td className="py-2.5 px-3.5">
                                <div className="flex items-center gap-2.5">
                                  {resolveAvatarUrl(m) ? (
                                    <img
                                      src={resolveAvatarUrl(m)!}
                                      alt=""
                                      className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200"
                                    />
                                  ) : (
                                    <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200">
                                      {m.full_name?.charAt(0)}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-extrabold text-slate-900 block truncate">{m.full_name}</span>
                                      {(m.role === 'admin' || m.division === 'BPH') && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 bg-purple-100 text-purple-800 border border-purple-200 rounded text-[9px] font-bold uppercase shrink-0">
                                          BPH
                                        </span>
                                      )}
                                      {m.role === 'kadiv' && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 rounded text-[9px] font-bold uppercase shrink-0">
                                          Kadiv
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-mono text-[10px] text-slate-400 block">
                                      {m.npm || m.nim}
                                      {(m as any).phone ? ` • ${(m as any).phone}` : ''}
                                    </span>
                                    {(memberProdi || memberSem || memberPen) && (
                                      <span className="text-[10px] text-slate-500 block truncate max-w-[200px]">
                                        {memberProdi ? `${memberProdi}` : ''}
                                        {memberSem ? ` • Sem ${memberSem}` : ''}
                                        {memberPen ? ` • Pen. ${memberPen}` : ''}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-600">{m.division}</td>
                              <td className="py-2.5 px-2.5 text-center font-bold text-slate-800">
                                {m.seluruh_hadir ?? m.total_hadir}
                              </td>
                              <td className="py-2.5 px-2.5 text-center text-slate-600">{m.total_izin}</td>
                              <td className="py-2.5 px-2.5 text-center text-slate-600">{m.total_sakit ?? 0}</td>
                              <td className="py-2.5 px-2.5 text-center font-semibold text-indigo-700">{m.delegasi_count ?? 0}</td>
                              <td className="py-2.5 px-2.5 text-center font-semibold text-emerald-700">{m.keaktifan_count ?? 0}</td>
                              <td className="py-2.5 px-3 text-right">
                                <span className="font-black text-blue-600">{m.total_points}</span>
                              </td>
                              <td className="py-2.5 px-3.5 text-center">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${predColor}`}>
                                  {m.predicate}
                                </span>
                                <span className="block mt-1 text-[10px] font-semibold text-slate-500">
                                  {m.attendance_percentage ?? 0}% kehadiran
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBonusTargetMember(m);
                                      setBonusCategory('Komunikasi Grup WA');
                                      setBonusPoints(10);
                                      setBonusNote('');
                                      setShowBonusPointsModal(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold border border-emerald-200 transition cursor-pointer text-[10px]"
                                    title="Tambah Nilai Keaktifan (Grup WA / Kontribusi)"
                                  >
                                    <Plus className="w-3 h-3 text-emerald-600" />
                                    <span>Nilai</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const rawPhone = String((m as any).phone || '').replace(/\D/g, '');
                                      if (!rawPhone || rawPhone.length < 9) {
                                        showToast(`Nomor WA ${m.full_name} belum diisi di profilnya.`, 'info');
                                        return;
                                      }
                                      const waPhone = rawPhone.startsWith('0')
                                        ? '62' + rawPhone.slice(1)
                                        : rawPhone.startsWith('62')
                                        ? rawPhone
                                        : '62' + rawPhone;
                                      const msg = encodeURIComponent(
                                        `Halo ${m.full_name}, izin konfirmasi keaktifan kegiatan GenBI UNMA (Kehadiran: ${m.total_hadir} kali, Poin: ${m.total_points}).`
                                      );
                                      window.open(`https://wa.me/${waPhone}?text=${msg}`, '_blank');
                                    }}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold border transition cursor-pointer text-[10px] ${
                                      (m as any).phone
                                        ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                        : 'bg-slate-50 hover:bg-slate-100 text-slate-400 border-slate-200'
                                    }`}
                                    title={
                                      (m as any).phone
                                        ? `Hubungi ${m.full_name} via WhatsApp (${(m as any).phone})`
                                        : 'Nomor WA belum diisi oleh anggota'
                                    }
                                  >
                                    <Phone className="w-3 h-3" />
                                    <span>WA</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openMemberReport(m)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold border border-blue-200 transition cursor-pointer text-[10px]"
                                    title="Cetak Rapor Keaktifan & Rekomendasi Beasiswa BI"
                                  >
                                    <Printer className="w-3 h-3 text-blue-600" />
                                    <span>Cetak PDF</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <PaginationControls
                    page={safeRekapPage}
                    totalPages={totalRekapPages}
                    onPageChange={setRekapPage}
                    className="mt-3"
                  />
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB BARU: LEADERBOARD & PERINGKAT KEAKTIFAN (TOP 3 PODIUM & FULL RANKING) */}
          {activeTab === 'leaderboard' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Header Banner Leaderboard */}
              <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    {leaderboardPublish.isPublished ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-black">
                        Terbit ke Anggota
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                        Draft Internal
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg sm:text-2xl font-black text-white tracking-tight">
                    {isKadiv
                      ? `Klasemen Poin Keaktifan Divisi ${user.division}`
                      : 'Klasemen Poin Keaktifan Anggota & BPH'}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                  {!isKadiv && (
                  <button
                    onClick={handleToggleLeaderboardPublish}
                    disabled={isTogglingPublish}
                    className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer shadow-md active:scale-95 disabled:opacity-50 ${
                      leaderboardPublish.isPublished
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    }`}
                    title={
                      leaderboardPublish.isPublished
                        ? 'Klik untuk menyembunyikan leaderboard dari akun anggota'
                        : 'Klik untuk menerbitkan leaderboard ke seluruh akun anggota'
                    }
                  >
                    {leaderboardPublish.isPublished ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{isTogglingPublish ? 'Memproses...' : 'Tutup / Rahasiakan'}</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isTogglingPublish ? 'Memproses...' : 'Terbitkan ke Anggota'}</span>
                      </>
                    )}
                  </button>
                  )}
                  <button
                    onClick={loadAdminData}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black transition cursor-pointer shadow-md active:scale-95"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Segarkan Skor</span>
                  </button>
                </div>
              </div>

              {/* PODIUM SPOTLIGHT TOP 3 ANGGOTA */}
              {scopedEvaluations.length >= 3 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end pt-2">
                    {/* JUARA 2 (PERAK) - Kiri */}
                    {scopedEvaluations[1] && (() => {
                      const p1 = sanitizeMemberIdentity(scopedEvaluations[1]);
                      const p1Avatar = resolveAvatarUrl(p1);
                      return (
                        <div className="order-2 md:order-1 p-5 rounded-3xl bg-white/90 backdrop-blur-md border border-slate-200/80 shadow-md flex flex-col items-center text-center space-y-3 relative overflow-hidden">
                          <div className="absolute top-3 left-3 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-black uppercase">
                            Peringkat #2
                          </div>
                          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-slate-200 to-slate-100 ring-4 ring-slate-300 shadow-md flex items-center justify-center text-slate-700 font-black text-xl mt-2 overflow-hidden relative">
                            {p1Avatar ? (
                              <img
                                src={p1Avatar}
                                alt={p1.full_name}
                                className="w-full h-full object-cover"
                                crossOrigin="anonymous"
                              />
                            ) : (
                              p1.full_name.charAt(0)
                            )}
                          </div>
                          <div className="space-y-0.5">
                            <h4 className="text-sm font-black text-slate-900 line-clamp-1">
                              {p1.full_name}
                            </h4>
                            <p className="text-[11px] text-slate-500 font-medium">
                              {p1.division} &bull; {resolveUserJabatan(p1)}
                            </p>
                          </div>
                          <div className="w-full py-2 px-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-around text-xs">
                            <div>
                              <span className="text-[10px] text-slate-400 font-bold block">TOTAL POIN</span>
                              <span className="font-black text-slate-800 text-sm">{p1.total_points} Poin</span>
                            </div>
                            <div className="w-px h-6 bg-slate-200" />
                            <div>
                              <span className="text-[10px] text-slate-400 font-bold block">KEHADIRAN</span>
                              <span className="font-black text-slate-800 text-sm">{p1.attendance_percentage}%</span>
                            </div>
                          </div>
                          <button
                            onClick={() => openMemberReport(p1)}
                            className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 text-slate-600" />
                            <span>Cetak Rapor PDF</span>
                          </button>
                        </div>
                      );
                    })()}

                    {/* JUARA 1 (EMAS) - Tengah (Highlight Spotlight) */}
                    {scopedEvaluations[0] && (() => {
                      const p0 = sanitizeMemberIdentity(scopedEvaluations[0]);
                      const p0Avatar = resolveAvatarUrl(p0);
                      return (
                        <div className="order-1 md:order-2 p-6 rounded-3xl bg-gradient-to-b from-amber-50/80 via-white to-white border-2 border-amber-300 shadow-xl shadow-amber-500/10 flex flex-col items-center text-center space-y-3.5 relative overflow-hidden -translate-y-2">
                          <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500" />
                          <div className="px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 text-xs font-black uppercase flex items-center gap-1 shadow-xs">
                            <Crown className="w-3.5 h-3.5 fill-slate-950" />
                            <span>Peringkat #1</span>
                          </div>
                          <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-amber-400 to-yellow-200 ring-4 ring-amber-300 shadow-lg flex items-center justify-center text-slate-950 font-black text-2xl overflow-hidden relative">
                            {p0Avatar ? (
                              <img
                                src={p0Avatar}
                                alt={p0.full_name}
                                className="w-full h-full object-cover"
                                crossOrigin="anonymous"
                              />
                            ) : (
                              p0.full_name.charAt(0)
                            )}
                          </div>
                          <div className="space-y-0.5">
                            <h4 className="text-base font-black text-slate-900 line-clamp-1">
                              {p0.full_name}
                            </h4>
                            <p className="text-xs text-amber-700 font-bold">
                              {p0.division} &bull; {resolveUserJabatan(p0)}
                            </p>
                          </div>
                          <div className="w-full py-2.5 px-4 rounded-2xl bg-amber-50/80 border border-amber-200/80 flex items-center justify-around text-xs">
                            <div>
                              <span className="text-[10px] text-amber-800 font-bold block">TOTAL POIN</span>
                              <span className="font-black text-amber-900 text-base">{p0.total_points} Poin</span>
                            </div>
                            <div className="w-px h-7 bg-amber-200" />
                            <div>
                              <span className="text-[10px] text-amber-800 font-bold block">KEHADIRAN</span>
                              <span className="font-black text-amber-900 text-base">{p0.attendance_percentage}%</span>
                            </div>
                          </div>
                          <button
                            onClick={() => openMemberReport(p0)}
                            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md shadow-blue-600/20"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Cetak Rapor Beasiswa BI (PDF)</span>
                          </button>
                        </div>
                      );
                    })()}

                    {/* JUARA 3 (PERUNGGU) - Kanan */}
                    {scopedEvaluations[2] && (() => {
                      const p2 = sanitizeMemberIdentity(scopedEvaluations[2]);
                      const p2Avatar = resolveAvatarUrl(p2);
                      return (
                        <div className="order-3 p-5 rounded-3xl bg-white/90 backdrop-blur-md border border-slate-200/80 shadow-md flex flex-col items-center text-center space-y-3 relative overflow-hidden">
                          <div className="absolute top-3 left-3 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                            Peringkat #3
                          </div>
                          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-amber-200 to-amber-100 ring-4 ring-amber-700/30 shadow-md flex items-center justify-center text-amber-900 font-black text-xl mt-2 overflow-hidden relative">
                            {p2Avatar ? (
                              <img
                                src={p2Avatar}
                                alt={p2.full_name}
                                className="w-full h-full object-cover"
                                crossOrigin="anonymous"
                              />
                            ) : (
                              p2.full_name.charAt(0)
                            )}
                          </div>
                          <div className="space-y-0.5">
                            <h4 className="text-sm font-black text-slate-900 line-clamp-1">
                              {p2.full_name}
                            </h4>
                            <p className="text-[11px] text-slate-500 font-medium">
                              {p2.division} &bull; {resolveUserJabatan(p2)}
                            </p>
                          </div>
                          <div className="w-full py-2 px-3 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-around text-xs">
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold block">TOTAL POIN</span>
                            <span className="font-black text-slate-800 text-sm">{p2.total_points} Poin</span>
                          </div>
                          <div className="w-px h-6 bg-slate-200" />
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold block">KEHADIRAN</span>
                            <span className="font-black text-slate-800 text-sm">{p2.attendance_percentage}%</span>
                          </div>
                        </div>
                          <button
                            onClick={() => openMemberReport(p2)}
                            className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 text-slate-600" />
                            <span>Cetak Rapor PDF</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* FILTER & PENCARIAN ANGGOTA LEADERBOARD */}
              <div className="p-4 rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/80 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cari nama anggota atau NPM..."
                    value={searchMember}
                    onChange={(e) => setSearchMember(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <Filter className="w-4 h-4 text-slate-400" />
                  {isKadiv ? (
                    <span className="flex-1 sm:flex-initial px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-700 font-bold">
                      Divisi {user.division}
                    </span>
                  ) : (
                    <select
                      value={selectedDivisionFilter}
                      onChange={(e) => setSelectedDivisionFilter(e.target.value)}
                      className="flex-1 sm:flex-initial px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-700 font-bold focus:outline-none focus:ring-2 focus:ring-blue-600/30 cursor-pointer"
                    >
                      {ALL_DIVISIONS.map((d) => (
                        <option key={d} value={d}>
                          {d === 'Semua' ? 'Semua Divisi' : d}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* TABEL LENGKAP KLASEMEN LEADERBOARD */}
              <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-slate-200/80 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-3.5 px-4 text-center">Rank</th>
                        <th className="py-3.5 px-4">Nama Lengkap & NPM</th>
                        <th className="py-3.5 px-4">Divisi & Jabatan</th>
                        <th className="py-3.5 px-4 text-center">Hadir / Izin / Sakit</th>
                        <th className="py-3.5 px-4 text-center">Delegasi / Keaktifan</th>
                        <th className="py-3.5 px-4 text-center">Total Poin</th>
                        <th className="py-3.5 px-4 text-center">Predikat</th>
                        <th className="py-3.5 px-4 text-center">Rapor PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {paginatedLeaderboardEvaluations.map((rawEv) => {
                        const ev = sanitizeMemberIdentity(rawEv);
                        const rank = evaluationRank(ev.total_points, scopedEvaluations);
                        const isTop1 = rank === 1;
                        const isTop2 = rank === 2;
                        const isTop3 = rank === 3;

                        return (
                          <tr
                            key={ev.user_id || ev.npm}
                            className={`hover:bg-blue-50/40 transition ${
                              isTop1 ? 'bg-amber-50/40' : isTop2 ? 'bg-slate-50/50' : isTop3 ? 'bg-orange-50/20' : ''
                            }`}
                          >
                            <td className="py-3.5 px-4 text-center font-bold tabular-nums">
                              {isTop1 ? (
                                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs shadow-xs">
                                  #1
                                </span>
                              ) : isTop2 ? (
                                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-200 text-slate-800 font-bold text-xs shadow-xs">
                                  #2
                                </span>
                              ) : isTop3 ? (
                                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-100 text-amber-800 font-bold text-xs shadow-xs">
                                  #3
                                </span>
                              ) : (
                                <span className="text-slate-400 font-mono text-xs">#{rank}</span>
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                {resolveAvatarUrl(ev) ? (
                                  <img
                                    src={resolveAvatarUrl(ev)!}
                                    alt={ev.full_name}
                                    className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200 shadow-xs"
                                    crossOrigin="anonymous"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-200 shadow-xs">
                                    {ev.full_name?.charAt(0)}
                                  </div>
                                )}
                                <div>
                                  <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                                    <span>{ev.full_name}</span>
                                    {(ev.role === 'admin' || ev.division === 'BPH') && (
                                      <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200 text-[9px] font-bold uppercase shrink-0">
                                        BPH
                                      </span>
                                    )}
                                    {ev.role === 'kadiv' && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-bold uppercase shrink-0">
                                        Kadiv
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono text-[11px] text-slate-400 font-bold block">
                                    {ev.npm || ev.nim || '-'}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4">
                              <span className="text-slate-700 font-semibold">{ev.division}</span>
                              <span className="text-[10px] text-slate-400 block font-medium">
                                {resolveUserJabatan(ev)}
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-center">
                              <div className="inline-flex items-center gap-1 font-mono text-[11px] font-bold">
                                <span className="text-emerald-600">{ev.seluruh_hadir ?? ev.total_hadir ?? 0}H</span>
                                <span className="text-slate-300">&bull;</span>
                                <span className="text-blue-600">{ev.total_izin || 0}I</span>
                                <span className="text-slate-300">&bull;</span>
                                <span className="text-amber-600">{ev.total_sakit || 0}S</span>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 text-center">
                              <div className="inline-flex items-center gap-1 font-mono text-[11px] font-bold">
                                <span className="text-indigo-600">{ev.delegasi_count ?? 0}D</span>
                                <span className="text-slate-300">&bull;</span>
                                <span className="text-purple-600">{ev.keaktifan_count ?? 0}K</span>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 text-center">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-black text-xs">
                                {ev.total_points} Poin
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                                  ev.predicate === 'Sangat Aktif'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : ev.predicate === 'Aktif'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                              >
                                {ev.predicate}
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-center">
                              <button
                                onClick={() => openMemberReport(ev)}
                                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-200 text-xs font-bold transition flex items-center gap-1 mx-auto cursor-pointer shadow-xs active:scale-95"
                                title="Download / Cetak PDF Rapor Resmi Bank Indonesia"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Rapor PDF</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <PaginationControls
                page={safeLeaderboardPage}
                totalPages={totalLeaderboardPages}
                onPageChange={setLeaderboardPage}
              />
            </div>
          )}

          {/* TAB 3: KELOLA WHITELIST SK ANGGOTA & KADIV */}
          {activeTab === 'whitelist' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
                    {isKadiv ? `Anggota divisi ${user.division}` : 'Daftar SK penerima beasiswa'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isKadiv
                      ? 'Data dibatasi sesuai divisi pada profil Kadiv.'
                      : 'Anggota dalam daftar ini dapat mengaktifkan akun SIMAK.'}
                  </p>
                </div>
                {!isKadiv && <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                  <button
                    onClick={() => setShowImportCsvModal(true)}
                    className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition cursor-pointer"
                    title="Import data banyak anggota sekaligus via file atau teks CSV"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Import CSV Massal</span>
                  </button>

                  <button
                    onClick={() => setShowAddWhitelistModal(true)}
                    className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-md shadow-blue-600/25 flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Tambah 1 Anggota</span>
                  </button>

                  {whitelistMembers.length > 0 && (
                    <button
                      onClick={handleDeleteAllWhitelist}
                      className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
                      title="Hapus semua anggota dari daftar SK Whitelist"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Hapus Semua</span>
                    </button>
                  )}
                </div>}
              </div>

              {/* Tabel Whitelist Anggota SK */}
              {isLoadingWhitelist ? (
                <div className="p-8 rounded-[24px] border border-slate-200 bg-white/70 text-center text-xs text-slate-400 font-medium">
                  Memuat daftar SK whitelist...
                </div>
              ) : whitelistMembers.length === 0 ? (
                <div className="p-8 rounded-[24px] border border-dashed border-slate-200 bg-white/70 text-center text-xs text-slate-400">
                  Belum ada data anggota yang didaftarkan ke whitelist. Klik "Tambah Anggota SK" untuk menambahkan penerima beasiswa baru.
                </div>
              ) : (
                <>
                <div className="overflow-x-auto rounded-3xl border border-slate-200/90 bg-white shadow-xs">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/90 text-slate-500 border-b border-slate-200">
                        <th className="py-3.5 px-4 font-black text-[11px] uppercase tracking-wider">NPM</th>
                        <th className="py-3.5 px-4 font-black text-[11px] uppercase tracking-wider">Nama Lengkap Sesuai SK</th>
                        <th className="py-3.5 px-4 font-black text-[11px] uppercase tracking-wider">Divisi</th>
                        <th className="py-3.5 px-4 font-black text-[11px] uppercase tracking-wider text-center">Jabatan / Role</th>
                        <th className="py-3.5 px-4 font-black text-[11px] uppercase tracking-wider text-center">Status Aktivasi</th>
                        {!isKadiv && <th className="py-3.5 px-4 font-semibold text-[11px] uppercase tracking-wider text-center">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedWhitelistMembers.map((rawW) => {
                        const w = sanitizeMemberIdentity(rawW);
                        const identifier = w.npm || w.nim || '-';
                        return (
                          <tr key={identifier} className="hover:bg-blue-50/30 transition">
                            <td className="py-3.5 px-4 font-mono font-bold text-slate-700">
                              <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200/80">
                                {identifier}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="font-extrabold text-slate-900 block">{w.full_name}</span>
                              {((w as any).study_program || (w as any).semester || (w as any).penerimaan) && (
                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                  {(w as any).study_program || ''}
                                  {(w as any).semester ? ` • Sem ${(w as any).semester}` : ''}
                                  {(w as any).penerimaan ? ` • Pen. ${(w as any).penerimaan}` : ''}
                                  {(w as any).gender ? ` (${(w as any).gender})` : ''}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 font-medium text-slate-600">{w.division}</td>
                            {!isKadiv && <td className="py-3.5 px-4 text-center">
                              {(() => {
                                const jab = resolveUserJabatan(w);
                                if (jab === 'Ketua Umum') {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-900 border border-amber-300 text-[10px] font-black shadow-xs">
                                      <Crown className="w-3 h-3 text-amber-600" />
                                      <span>Ketua Umum</span>
                                    </span>
                                  );
                                }
                                if (jab === 'Wakil Ketua Umum') {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-black shadow-xs">
                                      <Shield className="w-3 h-3 text-indigo-600" />
                                      <span>Wakil Ketua Umum</span>
                                    </span>
                                  );
                                }
                                if (jab.toLowerCase().includes('sekretaris')) {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-50 text-blue-900 border border-blue-200 text-[10px] font-black">
                                      <span>{jab}</span>
                                    </span>
                                  );
                                }
                                if (jab.toLowerCase().includes('bendahara')) {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 text-emerald-900 border border-emerald-200 text-[10px] font-black">
                                      <span>{jab}</span>
                                    </span>
                                  );
                                }
                                if (w.role === 'kadiv' || jab.toLowerCase().includes('kepala divisi')) {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-900 border border-amber-300 text-[10px] font-black shadow-xs">
                                      <span>{jab}</span>
                                    </span>
                                  );
                                }
                                if (w.role === 'admin' || w.division === 'BPH') {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-purple-100 text-purple-800 border border-purple-200 text-[10px] font-bold">
                                      <span>{jab || 'BPH'}</span>
                                    </span>
                                  );
                                }
                                return (
                                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
                                    <span>{jab || 'Anggota'}</span>
                                  </span>
                                );
                              })()}
                            </td>}
                            <td className="py-3.5 px-4 text-center">
                              {w.is_claimed ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 text-[10px] font-bold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                  <span>Sudah Aktif</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold">
                                  <span>Menunggu Aktivasi</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleOpenEditWhitelist(w)}
                                  className="p-2 rounded-xl text-blue-600 hover:bg-blue-50 border border-transparent hover:border-blue-200 transition cursor-pointer"
                                  title="Edit data anggota SK"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleDeleteWhitelist(identifier, w.npm)}
                                  className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer"
                                  title="Hapus dari SK Whitelist"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  page={safeWhitelistPage}
                  totalPages={totalWhitelistPages}
                  onPageChange={setWhitelistPage}
                  className="mt-3"
                />
                </>
              )}
            </div>
          )}

          {/* TAB 4: PENGHARGAAN TAHUNAN & REWARD MUBES (8 KATEGORI) */}
          {activeTab === 'mubes-awards' && (
            <MubesAwardsManager
              currentUser={user}
              members={evaluations.length > 0 ? evaluations : whitelistMembers}
              events={events}
              onToast={showToast}
              readOnly={isKadiv}
            />
          )}
        </main>

        {/* Footer Hak Cipta SIMAK GenBI & PD-Dev */}
        <Footer className="w-full border-t border-slate-200/80 bg-white/70 backdrop-blur-md text-slate-700" />
      </div>

      <MobileBottomNav
        activeId={activeTab}
        ariaLabel={isKadiv ? 'Navigasi Kadiv' : 'Navigasi BPH'}
        items={[
          {
            id: 'events',
            label: 'Kegiatan',
            icon: Calendar,
            badge: activeEventsCount,
            onSelect: () => setActiveTab('events'),
          },
          {
            id: 'verification',
            label: 'Verifikasi',
            icon: UserCheck,
            badge: pendingIzin.length,
            onSelect: () => setActiveTab('verification'),
          },
          {
            id: 'leaderboard',
            label: 'Peringkat',
            icon: Award,
            onSelect: () => setActiveTab('leaderboard'),
          },
          {
            id: 'whitelist',
            label: 'Anggota',
            icon: Users,
            onSelect: () => {
              setActiveTab('whitelist');
              loadWhitelistMembers();
            },
          },
          {
            id: 'mubes-awards',
            label: 'Lainnya',
            icon: QrCode,
            onSelect: () => setActiveTab('mubes-awards'),
          },
        ]}
      />

      {/* Modal Buat Acara Baru */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowCreateModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="text-base font-black text-slate-900">Buat Sesi Kegiatan Baru</h3>
            </div>

            <form onSubmit={handleCreateEvent} className="space-y-3.5 text-left">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Nama Acara / Proker</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Contoh: Rapat Pleno Evaluasi Semester"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Kategori</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as EventCategory)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none bg-white"
                  >
                    <option value="Proker">Proker</option>
                    <option value="Wajib">Wajib</option>
                    <option value="Rutin">Rutin</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Bobot Poin</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={newPoints}
                    onChange={(e) => setNewPoints(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                  />
                </div>
              </div>

              <WibDateTimePicker
                value={newDate}
                onChange={setNewDate}
                label="Tanggal & Jam Pelaksanaan"
                required
              />

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-blue-600" />
                  <span>Lokasi / Tempat Pelaksanaan</span>
                </label>
                <input
                  type="text"
                  required
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Contoh: Kampus Universitas Majalengka / SMAN 1 Majalengka"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Kode Token Presensi</label>
                  <button
                    type="button"
                    onClick={generateRandomToken}
                    className="text-[10px] font-black text-blue-600 hover:underline cursor-pointer"
                  >
                    Regenerate Token
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={newToken}
                  onChange={(e) => setNewToken(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl uppercase tracking-wider focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              {/* Opsi Geofencing Validasi Lokasi Kampus UNMA */}
              <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-900">
                      Wajib Presensi di Lokasi (GPS UNMA)
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={requireLocation}
                    onChange={(e) => setRequireLocation(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500 cursor-pointer"
                  />
                </div>

                {requireLocation && (
                  <div className="pt-1 flex items-center justify-between text-xs">
                    <span className="text-[11px] font-medium text-slate-600">Radius Toleransi:</span>
                    <select
                      value={targetRadius}
                      onChange={(e) => setTargetRadius(Number(e.target.value))}
                      className="px-2 py-1 text-xs border border-blue-200 rounded-lg bg-white font-bold"
                    >
                      <option value={150}>150 Meter (Gedung)</option>
                      <option value={250}>250 Meter (Area Kampus)</option>
                      <option value={500}>500 Meter (Lingkungan UNMA)</option>
                    </select>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmittingEvent}
                className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs rounded-xl shadow-md shadow-blue-600/25 disabled:opacity-60 cursor-pointer mt-1"
              >
                {isSubmittingEvent ? 'Menyimpan Acara...' : 'Simpan & Buka Sesi Presensi'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Acara */}
      {showEditEventModal && editingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => {
                setShowEditEventModal(false);
                setEditingEvent(null);
              }}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-bold mb-1">
                <Pencil className="w-3 h-3" />
                <span>Edit Agenda</span>
              </div>
              <h3 className="text-base font-black text-slate-900">Perbarui Rincian Agenda</h3>
              <p className="text-xs text-slate-500">Ubah judul, poin keaktifan, jadwal, atau token presensi</p>
            </div>

            <form onSubmit={handleUpdateEvent} className="space-y-3.5 text-left">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Nama Acara / Proker</label>
                <input
                  type="text"
                  required
                  value={editEventTitle}
                  onChange={(e) => setEditEventTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Kategori</label>
                  <select
                    value={editEventCategory}
                    onChange={(e) => setEditEventCategory(e.target.value as EventCategory)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none bg-white font-medium"
                  >
                    <option value="Proker">Proker Utama</option>
                    <option value="Wajib">Acara Wajib BI</option>
                    <option value="Rutin">Rapat Rutin</option>
                    <option value="Sosial">Kegiatan Sosial</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Poin Kehadiran</label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    required
                    value={editEventPoints}
                    onChange={(e) => setEditEventPoints(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none font-bold"
                  />
                </div>
              </div>

              <WibDateTimePicker
                value={editEventDate}
                onChange={setEditEventDate}
                label="Waktu Pelaksanaan"
                required
              />

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-blue-600" />
                  <span>Lokasi / Tempat Pelaksanaan</span>
                </label>
                <input
                  type="text"
                  required
                  value={editEventLocation}
                  onChange={(e) => setEditEventLocation(e.target.value)}
                  placeholder="Contoh: Kampus Universitas Majalengka / SMAN 1 Majalengka"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Kode Token Presensi</label>
                <input
                  type="text"
                  required
                  value={editEventToken}
                  onChange={(e) => setEditEventToken(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl uppercase tracking-wider focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                    <div>
                      <span className="text-xs font-bold text-slate-900 block leading-tight">
                        Wajib Presensi di Lokasi (GPS)
                      </span>
                      <span className="text-[10px] text-slate-500">
                        Cegah presensi dari luar area Kampus UNMA
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={editEventRequireLocation}
                    onChange={(e) => setEditEventRequireLocation(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500 cursor-pointer"
                  />
                </div>

                {editEventRequireLocation && (
                  <div className="pt-1 flex items-center justify-between text-xs">
                    <span className="text-[11px] font-medium text-slate-600">Radius Toleransi:</span>
                    <select
                      value={editEventRadius}
                      onChange={(e) => setEditEventRadius(Number(e.target.value))}
                      className="px-2 py-1 text-xs border border-blue-200 rounded-lg bg-white font-bold"
                    >
                      <option value={150}>150 Meter (Gedung)</option>
                      <option value={250}>250 Meter (Area Kampus)</option>
                      <option value={500}>500 Meter (Lingkungan UNMA)</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditEventModal(false);
                    setEditingEvent(null);
                  }}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingEvent}
                  className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs rounded-xl shadow-md shadow-blue-600/25 disabled:opacity-60 cursor-pointer"
                >
                  {isUpdatingEvent ? 'Menyimpan...' : 'Perbarui Agenda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tampilkan QR Code Besar Sesi & Scanner ID Card Anggota */}
      {showQrModal && activeQrEvent && (
        <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in ${isProjectorMode ? 'p-2' : 'p-4'}`}>
          <div className={`w-full rounded-[36px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 text-center relative border border-slate-100 max-h-[92vh] overflow-y-auto ${isProjectorMode && qrModalMode === 'display' ? 'max-w-2xl sm:p-8' : 'max-w-sm'}`}>
            <div className="flex items-center justify-end gap-1.5 -mt-1 -mr-1">
              {qrModalMode === 'display' && (
                <button
                  onClick={() => setIsProjectorMode(!isProjectorMode)}
                  className="hidden sm:inline-flex p-2 rounded-full text-slate-400 hover:text-blue-600 hover:bg-slate-100 transition cursor-pointer"
                  title={isProjectorMode ? 'Keluar mode layar penuh' : 'Mode Proyektor Penuh'}
                >
                  {isProjectorMode ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
                </button>
              )}
              <button
                onClick={() => {
                  stopBphScanner();
                  setShowQrModal(false);
                  setIsProjectorMode(false);
                  setQrModalMode('display');
                  setBphScanResult(null);
                }}
                className="p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="-mt-2">
              <span className="inline-block px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-black mb-1.5">
                PRESENSI RESMI &bull; {activeQrEvent.category.toUpperCase()}
              </span>
              <h3 className={`font-black text-slate-900 leading-snug ${isProjectorMode && qrModalMode === 'display' ? 'text-2xl' : 'text-base'}`}>
                {activeQrEvent.title}
              </h3>
              <p className="text-xs text-emerald-600 font-extrabold mt-1">
                +{activeQrEvent.points} Poin Keaktifan Mahasiswa
              </p>
            </div>

            {/* 2 Opsi Mode Presensi BPH */}
            {!isProjectorMode && (
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => {
                    setQrModalMode('display');
                    setBphScanResult(null);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    qrModalMode === 'display'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Kegiatan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsProjectorMode(false);
                    setQrModalMode('scan-id');
                    setBphScanResult(null);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    qrModalMode === 'scan-id'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Scan ID Card</span>
                </button>
              </div>
            )}

            {qrModalMode === 'display' ? (
              <>
                {/* Render QR Besar */}
                <div className={`mx-auto bg-white p-4 sm:p-5 rounded-3xl border-4 border-dashed border-blue-500 flex flex-col items-center justify-center shadow-2xl w-full aspect-square ${isProjectorMode ? 'max-w-[320px]' : 'max-w-[248px]'}`}>
                  <QRCodeSVG
                    value={activeQrEvent.qr_token}
                    size={isProjectorMode ? 280 : 220}
                    level="H"
                    includeMargin={false}
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] text-slate-400 font-bold uppercase tracking-wider">
                    Kode Token Sesi Presensi
                  </span>
                  <div className={`font-mono font-black text-slate-900 tracking-widest bg-slate-100 py-1.5 px-4 rounded-xl inline-block border border-slate-200 shadow-inner ${isProjectorMode ? 'text-2xl' : 'text-base'}`}>
                    {activeQrEvent.qr_token}
                  </div>
                </div>

                <p className="text-xs text-slate-400 font-medium">
                  Anggota dapat langsung membuka kamera pemindai di aplikasi SIMAK GENBI atau mengetik kode token di atas.
                </p>
              </>
            ) : (
              <div className="space-y-3">
                {/* Viewfinder Kamera Scanner ID Card Anggota (Persegi 1:1) */}
                <div className="relative w-full max-w-[270px] aspect-square mx-auto rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 shadow-inner flex items-center justify-center">
                  <div id="bph-id-qr-reader" className="w-full h-full flex items-center justify-center" />
                  {!bphScannerActive && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 text-xs gap-2 pointer-events-none">
                      <Camera className="w-7 h-7 text-blue-400" />
                      <span>Mengaktifkan kamera scanner...</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBphCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Ganti Kamera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => bphQrImageInputRef.current?.click()}
                    disabled={isScanningBphImage}
                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{isScanningBphImage ? 'Membaca...' : 'Pilih Foto ID Card'}</span>
                  </button>
                  <input
                    ref={bphQrImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleBphScanImageFile}
                    className="hidden"
                  />
                  <div id="bph-id-qr-file-temp" className="hidden" />
                </div>

                {bphScanResult && (
                  <div
                    className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 text-left border ${
                      bphScanResult.type === 'success'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : bphScanResult.type === 'info'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    {bphScanResult.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    ) : bphScanResult.type === 'info' ? (
                      <Info className="w-4 h-4 shrink-0 text-blue-600" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    )}
                    <span>{bphScanResult.message}</span>
                  </div>
                )}

                <p className="text-[11px] text-slate-400 font-medium">
                  Arahkan kamera ke QR Code pada Kartu ID Digital anggota yang hadir langsung di lokasi.
                </p>
              </div>
            )}
          </div>
        </div>
      )}



      {/* Modal Detail Peserta Hadir / Izin pada Sesi */}
      {selectedEventForParticipants && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-lg rounded-[32px] bg-white p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[85vh] flex flex-col">
            <button
              onClick={() => setSelectedEventForParticipants(null)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold mb-1">
                  Detail Presensi Kegiatan
                </span>
                <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                  {selectedEventForParticipants.title}
                </h3>
                <p className="text-xs text-slate-500">
                  Total Terdata: {participants.length} Anggota
                </p>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-center flex-wrap">
                {!isKadiv && (
                <button
                  type="button"
                  onClick={() => setSelectedEventForPrintAttendance({
                    event: selectedEventForParticipants,
                    participants,
                  })}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                  title="Cetak Berita Acara & Daftar Hadir Fisik (PDF / Print)"
                >
                  <Printer className="w-3.5 h-3.5 text-blue-400" />
                  <span>Cetak Daftar Hadir</span>
                </button>
                )}
                {!isKadiv && (
                <button
                  type="button"
                  onClick={() => setShowManualAttendanceModal(!showManualAttendanceModal)}
                  className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs border border-blue-200 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ Presensi Manual</span>
                </button>
                )}
                {!isKadiv && (
                  <button
                    type="button"
                    onClick={() => openDirectIzinModal(selectedEventForParticipants.id)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs border border-emerald-200 flex items-center gap-1.5 transition cursor-pointer"
                    title="Izinkan anggota tidak hadir secara langsung (Dispensasi BPH)"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Izinkan Langsung</span>
                  </button>
                )}
              </div>
            </div>

            {/* Form Presensi Manual (Jika Dibuka) */}
            {showManualAttendanceModal && (
              <form onSubmit={handleAddManualAttendance} className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-2xl space-y-2 animate-in fade-in">
                <div className="flex items-center justify-between text-[11px] font-bold text-blue-900">
                  <span>Input Presensi Manual Anggota:</span>
                  <button
                    type="button"
                    onClick={() => setShowManualAttendanceModal(false)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={manualMemberNpm}
                    onChange={(e) => setManualMemberNpm(e.target.value)}
                    placeholder="Masukkan NPM (contoh: 2414101058)"
                    className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSubmittingManualAtt}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-60 cursor-pointer"
                  >
                    {isSubmittingManualAtt ? 'Menyimpan...' : 'Hadirkan'}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  Gunakan fitur ini jika ada anggota yang hadir tetapi kendala HP/kamera saat memindai token.
                </p>
              </form>
            )}

            {/* List Peserta */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {isLoadingParticipants ? (
                <div className="py-8 text-center text-xs text-slate-400 font-medium">
                  Memuat data peserta...
                </div>
              ) : participants.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 font-medium">
                  Belum ada anggota yang melakukan presensi atau mengajukan izin pada sesi ini.
                </div>
              ) : (
                participants.map((p) => {
                  const note = extractAttendanceNote(p.proof_url);
                  const isIzin = p.status === 'izin';
                  const isSakit = p.status === 'sakit';
                  const isAlfa = p.status === 'alfa';
                  const isDelegasi = p.status === 'delegasi';
                  const badgeClass =
                    p.status === 'hadir'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : isAlfa
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : isDelegasi
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200';
                  const badgeLabel =
                    p.status === 'hadir'
                      ? 'Hadir'
                      : isDelegasi
                      ? `Delegasi ${p.verified ? '(Disetujui)' : '(Tertunda)'}`
                      : isAlfa
                      ? 'Alfa'
                      : `${isSakit ? 'Sakit' : isIzin ? 'Izin' : p.status} ${
                          p.verified ? '(Disetujui)' : '(Tertunda)'
                        }`;

                  return (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-slate-900 block">{p.full_name}</span>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500">
                          <span>{p.npm || p.nim}</span>
                          <span>&bull;</span>
                          <span>{p.division}</span>
                          <span>&bull;</span>
                          <span className="text-blue-700 font-sans font-bold bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200/50">
                            {formatDateTimeWIB(p.scanned_at)}
                          </span>
                        </div>
                        {note && (
                          <p className="mt-1.5 text-[10px] sm:text-[11px] text-slate-600 bg-white border border-slate-200/80 rounded-lg px-2 py-1 leading-relaxed break-words">
                            <span className="font-bold text-slate-700">Keterangan: </span>
                            {note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-bold ${badgeClass}`}
                        >
                          {p.status === 'hadir' && <UserCheck className="w-3 h-3" />}
                          <span>{badgeLabel}</span>
                        </span>

                        <button
                          type="button"
                          onClick={() => handleDeleteParticipant(p.id, p.full_name)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Hapus presensi peserta ini"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 text-right">
              <button
                type="button"
                onClick={() => setSelectedEventForParticipants(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}



      {/* Modal Dispensasi Izin Langsung BPH */}
      {showDirectIzinModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-lg rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setShowDirectIzinModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="pr-8">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black uppercase tracking-wider mb-1">
                <Shield className="w-3 h-3" />
                <span>Dispensasi BPH</span>
              </span>
              <h3 className="text-base font-black text-slate-900">
                Izinkan Anggota Langsung
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Catat izin/sakit resmi untuk anggota yang berhalangan hadir tanpa perlu mengajukan izin mandiri. Keterangan akan tampil jelas di riwayat anggota.
              </p>
            </div>

            <form onSubmit={handleSubmitDirectIzin} className="space-y-4 text-left">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Agenda Kegiatan *
                </label>
                <select
                  required
                  value={directIzinEventId}
                  onChange={(e) => setDirectIzinEventId(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl bg-white font-medium focus:ring-2 focus:ring-emerald-600/25 focus:outline-none cursor-pointer"
                >
                  <option value="" disabled>
                    Pilih agenda kegiatan...
                  </option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} — {formatDateTimeWIB(ev.event_date)}
                    </option>
                  ))}
                </select>
                {events.length === 0 && (
                  <p className="text-[10px] text-amber-700 font-medium">
                    Belum ada agenda kegiatan yang tersedia. Buat agenda terlebih dahulu.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Anggota yang Diizinkan *
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={directIzinMemberSearch}
                    onChange={(e) => setDirectIzinMemberSearch(e.target.value)}
                    placeholder="Cari nama, NPM, divisi, atau jabatan..."
                    className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-600/25 focus:outline-none"
                  />
                </div>

                {directIzinSelectedMember && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-emerald-950 truncate">
                        {directIzinSelectedMember.full_name}
                      </p>
                      <p className="text-[10px] font-mono text-emerald-700 truncate">
                        {directIzinSelectedMember.npm || directIzinSelectedMember.nim} • {directIzinSelectedMember.division}
                      </p>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  </div>
                )}

                <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                  {directIzinMembers.length === 0 ? (
                    <p className="p-3 text-center text-[11px] text-slate-400">
                      Anggota tidak ditemukan.
                    </p>
                  ) : (
                    directIzinMembers.map((m) => {
                      const selected = directIzinMemberId === m.user_id;
                      return (
                        <button
                          type="button"
                          key={m.user_id}
                          onClick={() => setDirectIzinMemberId(m.user_id)}
                          className={`w-full p-2.5 text-left flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                            selected ? 'bg-emerald-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block font-bold text-slate-900 truncate">
                              {m.full_name}
                            </span>
                            <span className="block text-[10px] font-mono text-slate-500 truncate">
                              {m.npm || m.nim} • {m.division}
                              {m.jabatan ? ` • ${m.jabatan}` : ''}
                            </span>
                          </span>
                          {selected && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Jenis Dispensasi *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDirectIzinStatus('izin')}
                    className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      directIzinStatus === 'izin'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Izin
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirectIzinStatus('sakit')}
                    className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      directIzinStatus === 'sakit'
                        ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Sakit
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase flex items-center justify-between gap-2">
                  <span>Keterangan / Alasan *</span>
                  <span className="font-mono font-medium normal-case text-[10px] text-slate-400">
                    {directIzinNote.trim().length} karakter
                  </span>
                </label>
                <textarea
                  required
                  rows={3}
                  minLength={5}
                  value={directIzinNote}
                  onChange={(e) => setDirectIzinNote(e.target.value)}
                  placeholder="Contoh: Mengikuti lomba tingkat nasional di luar kota / sakit demam dan tidak dapat mengakses aplikasi."
                  className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-600/25 focus:outline-none resize-none leading-relaxed"
                />
                <p className="text-[10px] text-slate-400">
                  Wajib jelas (minimal 5 karakter). Catatan disimpan sebagai &ldquo;Dispensasi BPH&rdquo; di riwayat anggota.
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Status akan langsung <strong>disetujui</strong> dan anggota mendapat{' '}
                  <strong>+{directIzinPoints} Poin</strong> Izin/Sakit tanpa perlu verifikasi ulang.
                </span>
              </div>

              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowDirectIzinModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDirectIzin || events.length === 0}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmittingDirectIzin ? 'Menyimpan...' : 'Izinkan Langsung'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Anggota ke Whitelist SK */}
      {showAddWhitelistModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowAddWhitelistModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-black uppercase tracking-wider mb-1">
                Registrasi Tertutup
              </div>
              <h3 className="text-base font-black text-slate-900">
                Tambah Anggota SK ke Whitelist
              </h3>
              <p className="text-xs text-slate-500">
                Daftarkan NPM dan Nama Anggota resmi sesuai SK agar mereka dapat mengaktifkan akun.
              </p>
            </div>

            <form onSubmit={handleAddWhitelistMember} className="space-y-3.5 text-left pt-1">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">NPM Anggota</label>
                <input
                  type="text"
                  required
                  value={whiteNpm}
                  onChange={(e) => setWhiteNpm(e.target.value)}
                  placeholder="Contoh: 22.14.1.0028 atau 2414101078"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Nama Lengkap Sesuai SK
                </label>
                <input
                  type="text"
                  required
                  value={whiteFullName}
                  onChange={(e) => setWhiteFullName(e.target.value)}
                  placeholder="Nama Lengkap Anggota"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Divisi</label>
                  <select
                    value={whiteDivision}
                    onChange={(e) => {
                      const div = e.target.value;
                      setWhiteDivision(div);
                      if (div === 'BPH') {
                        setWhiteRole('admin');
                        setWhiteJabatan('Ketua Umum');
                      } else if (div === 'Belum Ada Divisi') {
                        setWhiteRole('member');
                        setWhiteJabatan('Penerima Beasiswa Baru');
                      } else {
                        setWhiteRole('member');
                        setWhiteJabatan('Anggota');
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none bg-white font-medium"
                  >
                    {masterDivisionsList.map((div) => (
                      <option key={div} value={div}>
                        {div}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Jabatan / Role</label>
                  <select
                    value={whiteJabatan}
                    onChange={(e) => {
                      const jabName = e.target.value;
                      setWhiteJabatan(jabName);
                      const matched = masterJabatanList.find((j) => j.name === jabName);
                      if (matched) {
                        setWhiteRole(matched.role);
                        if (matched.division && matched.division !== 'all' && matched.division !== 'Belum Ada Divisi') {
                          setWhiteDivision(matched.division);
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none bg-white font-bold"
                  >
                    {whiteDivision === 'BPH' ? (
                      masterJabatanList
                        .filter((j) => j.division === 'BPH' || j.role === 'admin')
                        .map((j) => (
                          <option key={j.id} value={j.name}>
                            {j.name}
                          </option>
                        ))
                    ) : (
                      masterJabatanList
                        .filter((j) => j.division !== 'BPH')
                        .map((j) => (
                          <option key={j.id} value={j.name}>
                            {j.name}
                          </option>
                        ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2 space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Program Studi</label>
                  <input
                    type="text"
                    value={whiteStudyProgram}
                    onChange={(e) => setWhiteStudyProgram(e.target.value)}
                    placeholder="cth: Informatika"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Semester</label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={whiteSemester}
                    onChange={(e) => setWhiteSemester(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">L / P</label>
                  <select
                    value={whiteGender}
                    onChange={(e) => setWhiteGender(e.target.value as 'L' | 'P')}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    <option value="L">L (Laki-laki)</option>
                    <option value="P">P (Perempuan)</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-4 space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Penerimaan Ke-</label>
                  <select
                    value={whitePenerimaan}
                    onChange={(e) => setWhitePenerimaan(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    <option value={1}>Penerimaan 1 (Batch 1)</option>
                    <option value={2}>Penerimaan 2 (Batch 2)</option>
                    <option value={3}>Penerimaan 3 (Batch 3)</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddWhitelistModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingWhitelist}
                  className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/25 transition cursor-pointer disabled:opacity-70"
                >
                  {isSavingWhitelist ? 'Menyimpan...' : 'Tambahkan ke SK'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit SK Anggota Whitelist */}
      {showEditWhitelistModal && editingWhitelist && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => {
                setShowEditWhitelistModal(false);
                setEditingWhitelist(null);
              }}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-black uppercase tracking-wider mb-1 border border-amber-200">
                <Pencil className="w-3 h-3" />
                <span>Edit SK Anggota</span>
              </div>
              <h3 className="text-base font-black text-slate-900">
                Perbarui Data Penerima Beasiswa
              </h3>
              <p className="text-xs text-slate-500">
                NPM: <span className="font-mono font-bold text-slate-700">{editingWhitelist.npm}</span>
              </p>
            </div>

            <form onSubmit={handleUpdateWhitelist} className="space-y-3.5 text-left pt-1">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">
                  Nama Lengkap Sesuai SK
                </label>
                <input
                  type="text"
                  required
                  value={editWhiteFullName}
                  onChange={(e) => setEditWhiteFullName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Divisi</label>
                  <select
                    value={editWhiteDivision}
                    onChange={(e) => {
                      const div = e.target.value;
                      setEditWhiteDivision(div);
                      if (div === 'BPH') {
                        setEditWhiteRole('admin');
                        if (!editWhiteJabatan || editWhiteJabatan === 'Anggota' || editWhiteJabatan === 'Kepala Divisi') {
                          setEditWhiteJabatan('Ketua Umum');
                        }
                      } else if (div === 'Belum Ada Divisi') {
                        setEditWhiteRole('member');
                        setEditWhiteJabatan('Penerima Beasiswa Baru');
                      } else {
                        if (editWhiteRole === 'admin') {
                          setEditWhiteRole('member');
                          setEditWhiteJabatan('Anggota');
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none bg-white font-medium"
                  >
                    {masterDivisionsList.map((div) => (
                      <option key={div} value={div}>
                        {div}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Jabatan / Role</label>
                  <select
                    value={editWhiteJabatan}
                    onChange={(e) => {
                      const jabName = e.target.value;
                      setEditWhiteJabatan(jabName);
                      const matched = masterJabatanList.find((j) => j.name === jabName);
                      if (matched) {
                        setEditWhiteRole(matched.role);
                        if (matched.division && matched.division !== 'all' && matched.division !== 'Belum Ada Divisi') {
                          setEditWhiteDivision(matched.division);
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-600/30 focus:outline-none bg-white font-bold"
                  >
                    {editWhiteDivision === 'BPH' ? (
                      masterJabatanList
                        .filter((j) => j.division === 'BPH' || j.role === 'admin')
                        .map((j) => (
                          <option key={j.id} value={j.name}>
                            {j.name}
                          </option>
                        ))
                    ) : (
                      masterJabatanList
                        .filter((j) => j.division !== 'BPH')
                        .map((j) => (
                          <option key={j.id} value={j.name}>
                            {j.name}
                          </option>
                        ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2 space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Program Studi</label>
                  <input
                    type="text"
                    value={editWhiteStudyProgram}
                    onChange={(e) => setEditWhiteStudyProgram(e.target.value)}
                    placeholder="cth: Informatika"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Semester</label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={editWhiteSemester}
                    onChange={(e) => setEditWhiteSemester(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">L / P</label>
                  <select
                    value={editWhiteGender}
                    onChange={(e) => setEditWhiteGender(e.target.value as 'L' | 'P')}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    <option value="L">L (Laki-laki)</option>
                    <option value="P">P (Perempuan)</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-4 space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase">Penerimaan Ke-</label>
                  <select
                    value={editWhitePenerimaan}
                    onChange={(e) => setEditWhitePenerimaan(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    <option value={1}>Penerimaan 1 (Batch 1)</option>
                    <option value={2}>Penerimaan 2 (Batch 2)</option>
                    <option value={3}>Penerimaan 3 (Batch 3)</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditWhitelistModal(false);
                    setEditingWhitelist(null);
                  }}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingWhitelist}
                  className="flex-1 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-md shadow-blue-600/25 transition cursor-pointer disabled:opacity-70"
                >
                  {isUpdatingWhitelist ? 'Menyimpan...' : 'Perbarui Data SK'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



      {/* Modal Import Massal CSV Whitelist */}
      {showImportCsvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-lg rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowImportCsvModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-black uppercase tracking-wider mb-1">
                Batch Import BPH
              </div>
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                Impor Massal Whitelist Anggota (CSV / Excel)
              </h3>
              <p className="text-xs text-slate-500">
                Salin dan tempel daftar penerima beasiswa atau pilih file .csv/.txt untuk mendaftarkan seluruh anggota dalam sekali klik.
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
              <span className="font-bold block text-slate-800">Format Kolom (Pemisah Koma atau Tab):</span>
              <p className="font-mono text-[10px] bg-white p-1.5 rounded-lg border border-slate-200 text-slate-700">
                NPM, Nama Lengkap, Divisi, Role, Prodi, Semester, L/P, Penerimaan
              </p>
              <p className="text-[10px] text-slate-400">
                Contoh: <code>2323101002, Fitri Indriyani, Belum Ada Divisi, member, Pendidikan Bahasa Inggris, 7, P, 2</code>
              </p>
            </div>

            {/* Input File CSV Alternatif */}
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition">
                <UploadCloud className="w-3.5 h-3.5 text-slate-600" />
                <span>Pilih Berkas .csv/.txt</span>
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (file.size > 2 * 1024 * 1024) {
                        showToast('Ukuran berkas CSV maksimal 2 MB.', 'warning');
                        e.target.value = '';
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = (event) => {
                        const content = event.target?.result as string;
                        if (content) setCsvText(content);
                      };
                      reader.readAsText(file);
                    }
                  }}
                />
              </label>

              {csvText && (
                <button
                  type="button"
                  onClick={() => setCsvText('')}
                  className="text-xs text-rose-500 hover:underline font-bold"
                >
                  Bersihkan Teks
                </button>
              )}
            </div>

            {/* Area Teks CSV */}
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Tempelkan baris data CSV di sini...&#10;2414101058, Muhamad Fahmi, Belum Ada Divisi, member&#10;2405101088, Muhamad Agung Aprizal, BPH, admin"
              className="w-full p-3 text-xs font-mono border border-slate-200 rounded-2xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 resize-none"
            />

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={() => setShowImportCsvModal(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleImportCsv}
                disabled={isImportingCsv || !csvText.trim()}
                className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/25 transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                {isImportingCsv ? 'Mengimpor Data...' : 'Mulai Impor Massal'}
              </button>
            </div>
          </div>
        </div>
      )}



      {/* Modal Dialog Tolak Izin dengan Alasan */}
      {rejectAttendanceId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 text-left max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setRejectAttendanceId(null)}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mb-2">
                <XCircle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-black text-slate-900">
                Tolak Pengajuan Izin
              </h3>
              <p className="text-xs text-slate-500">
                Status kehadiran akan otomatis diubah menjadi <strong>Alfa</strong> (0 poin). Masukkan alasan resmi penolakan untuk evaluasi BPH.
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-600 uppercase">
                Alasan Penolakan
              </label>
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Contoh: Bukti surat tidak valid, tidak ada stempel basah/tanda tangan, atau diajukan melebihi batas waktu."
                className="w-full p-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/30 resize-none"
              />
            </div>

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={() => setRejectAttendanceId(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleRejectIzin}
                disabled={isSubmittingRejection || !rejectionReason.trim()}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-md shadow-rose-600/20 transition cursor-pointer disabled:opacity-60"
              >
                {isSubmittingRejection ? 'Memproses...' : 'Tolak & Tandai Alfa'}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Modal Cetak Rapor Keaktifan & Rekomendasi Beasiswa Bank Indonesia */}
      {canPrintMemberReport && selectedReportMember && (
        <MemberReportModal
          evaluation={selectedReportMember}
          onClose={() => setSelectedReportMember(null)}
        />
      )}

      {/* Modal Cetak Berita Acara & Daftar Hadir Presensi Kegiatan */}
      {selectedEventForPrintAttendance && (
        <AttendanceSheetModal
          event={selectedEventForPrintAttendance.event}
          participants={selectedEventForPrintAttendance.participants}
          onClose={() => setSelectedEventForPrintAttendance(null)}
        />
      )}

      {/* Modal Penilaian Keaktifan Tambahan oleh BPH */}
      {showBonusPointsModal && bonusTargetMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-[32px] bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative border border-slate-100 max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setShowBonusPointsModal(false);
                setBonusTargetMember(null);
              }}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="text-base font-black text-slate-900">Nilai Keaktifan Anggota</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {bonusTargetMember.full_name} ({bonusTargetMember.npm || bonusTargetMember.nim}) &bull; Saat ini{' '}
                <strong className="text-blue-600">{bonusTargetMember.total_points} Poin</strong>
              </p>
            </div>

            <form onSubmit={handleSubmitBonusPoints} className="space-y-3.5 text-left">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Kategori Penilaian</label>
                <select
                  value={bonusCategory}
                  onChange={(e) => setBonusCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                >
                  <option value="Komunikasi Grup WA">Komunikasi Grup WA</option>
                  <option value="Kontribusi Kepanitiaan">Kontribusi Kepanitiaan</option>
                  <option value="Inisiatif & Disiplin">Inisiatif &amp; Disiplin</option>
                  <option value="Penyesuaian Lainnya">Penyesuaian Lainnya</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Poin Tambahan / Penyesuaian</label>
                <div className="flex items-center gap-1.5">
                  {[5, 10, 15, -5].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setBonusPoints(val)}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-black border transition cursor-pointer ${
                        bonusPoints === val
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {val > 0 ? `+${val}` : val}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  required
                  value={bonusPoints}
                  onChange={(e) => setBonusPoints(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase">Catatan Singkat (Opsional)</label>
                <input
                  type="text"
                  placeholder="Contoh: Aktif berdiskusi & respon cepat di grup WA"
                  value={bonusNote}
                  onChange={(e) => setBonusNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                />
              </div>

              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowBonusPointsModal(false);
                    setBonusTargetMember(null);
                  }}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingBonus}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-60"
                >
                  {isSavingBonus ? 'Menyimpan...' : 'Simpan Nilai'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default AdminDashboardPage;
