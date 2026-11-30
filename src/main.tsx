import './lib/pwaInstall';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { registerSW } from 'virtual:pwa-register';

// Migrasi otomatis cache lokal lama ke standar penilaian BPH & 60 anggota resmi (1x jalan)
try {
  const BPH_VERSION = '2026-bph-v13';
  if (localStorage.getItem('simak_bph_schema_version') !== BPH_VERSION) {
    const staleKeys = [
      'simak_point_settings',
      'simak_events_cache',
      'simak_events_overrides',
      'simak_deleted_events',
      'simak_awards_state',
      'simak_leaderboard_cache',
      'simak_evaluations_cache',
      'simak_evaluations_overrides',
      'simak_all_attendances',
    ];
    staleKeys.forEach((k) => localStorage.removeItem(k));
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith('simak_eval_') || k.startsWith('simak_attendances_')) {
        localStorage.removeItem(k);
      }
    });
    // Bersihkan session lama jika masih mengandung Ahmad Fauzi, NPM dummy 2214100048, atau Ketua UUID a1111111 dengan NPM 2414101078
    try {
      const rawSess = localStorage.getItem('simak_user_session');
      if (rawSess) {
        const sess = JSON.parse(rawSess);
        if (
          String(sess?.fullName || '').toLowerCase().includes('ahmad fauzi') ||
          sess?.npm === '2214100048' ||
          sess?.id === 'a1111111-1111-1111-1111-111111111111' ||
          (sess?.npm === '2414101078' && (sess?.division === 'BPH' || sess?.role === 'admin'))
        ) {
          if (sess?.role === 'superadmin') {
            sess.fullName = 'Super Admin';
          } else if (sess?.id === 'a1111111-1111-1111-1111-111111111111') {
            sess.npm = '2405101088';
            sess.nim = '2405101088';
            sess.fullName = 'Muhamad Agung Aprizal';
            sess.division = 'BPH';
            sess.role = 'admin';
          } else if (sess?.npm === '2214100048') {
            sess.npm = '2414101058';
            sess.nim = '2414101058';
            sess.division = 'Belum Ada Divisi';
          } else if (sess?.npm === '2414101078') {
            sess.fullName = 'Pangki Deswa Rayhandi';
            sess.division = 'Belum Ada Divisi';
            sess.role = 'member';
          }
          localStorage.setItem('simak_user_session', JSON.stringify(sess));
        }
      }
    } catch {}
    // Bersihkan override lama untuk 2414101078, 2405101088, 2414101058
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
    localStorage.setItem('simak_bph_schema_version', BPH_VERSION);
  }
} catch {}

// Registrasi Service Worker PWA agar terpasang sebagai WebAPK Standalone (tanpa address bar / icon browser)
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    console.log('[SIMAK GENBI PWA] Versi baru tersedia, memperbarui otomatis...');
    updateSW(true);
  },
  onOfflineReady() {
    console.log('[SIMAK GENBI PWA] Aplikasi siap bekerja secara offline.');
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
