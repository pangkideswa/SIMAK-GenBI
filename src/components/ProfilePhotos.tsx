import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clearLegacyPhotos, loadProfilePhotos, photoDirectory, saveProfilePhoto, type PhotoIdentity, type PhotoRow } from '../lib/profilePhotos';
import { supabase } from '../lib/supabase';

const Photos = createContext<{
  lookup: ReturnType<typeof photoDirectory>;
  save: (photo: string | null) => Promise<void>;
} | null>(null);

export function ProfilePhotos({ userId, role, children }: { userId: string; role: string; children: ReactNode }) {
  const [rows, setRows] = useState<PhotoRow[]>([]);
  const version = useRef(0);
  const lookup = useMemo(() => photoDirectory(rows), [rows]);

  useEffect(() => {
    try { clearLegacyPhotos(window.localStorage); } catch { /* Storage may be disabled. */ }
    let cached: PhotoRow[] = [];
    let busy = false;
    let queued = false;
    let stopped = false;
    async function refresh() {
      if (stopped || document.hidden) return;
      if (busy) { queued = true; return; }
      busy = true;
      const request = version.current;
      try {
        const next = await loadProfilePhotos(supabase, cached);
        if (!stopped && request === version.current) {
          cached = next;
          setRows(next);
        } else if (!stopped) queued = true;
      } catch (error) {
        if (!stopped && request === version.current && error && typeof error === 'object'
          && 'code' in error && ['42501', 'PGRST301', 'PGRST303'].includes(String(error.code))) {
          cached = [];
          setRows([]);
        }
        console.warn('Foto profil belum dapat dimuat dari Supabase.');
      } finally {
        busy = false;
        if (queued) { queued = false; void refresh(); }
      }
    }
    const channel = supabase.channel('profile-photos-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, refresh)
      .subscribe();
    void refresh();
    // Also support installations without Realtime publication for profiles.
    const timer = window.setInterval(refresh, 120000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      void supabase.removeChannel(channel);
    };
  }, [userId, role]);

  const save = useCallback(async (photo: string | null) => {
    const confirmed = await saveProfilePhoto(supabase, userId, photo);
    version.current++;
    setRows(prev => [...prev.filter(row => row.id !== userId), confirmed]);
  }, [userId]);
  return <Photos.Provider value={{ lookup, save }}>{children}</Photos.Provider>;
}

export function useProfilePhotos() {
  const photos = useContext(Photos);
  if (!photos) throw new Error('ProfilePhotos provider missing');
  return photos;
}

type Member = PhotoIdentity & { fullName?: string; full_name?: string };

export function MemberPhoto({ member, className = 'size-7 rounded-full', fallback }: {
  member?: Member; className?: string; fallback?: ReactNode;
}) {
  const { lookup } = useProfilePhotos();
  const src = lookup(member);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => { setFailed(null); }, [src]);
  if (src && src !== failed) {
    return <img src={src} alt="" draggable={false} referrerPolicy="no-referrer"
      className={className + ' shrink-0 object-cover'} onError={() => setFailed(src)} />;
  }
  return fallback ?? <span aria-hidden="true" className={className + ' inline-flex shrink-0 items-center justify-center bg-slate-100 text-slate-700 text-xs font-bold'}>
    {(member?.full_name || member?.fullName || '?').charAt(0)}
  </span>;
}
