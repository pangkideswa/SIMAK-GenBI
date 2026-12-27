// @ts-nocheck
import type { VercelRequest, VercelResponse } from '@vercel/node';

// Kosong secara default agar klien selalu menggunakan /events-cloud.json & Supabase sebagai sumber resmi
let eventsMemory: any[] = [];

// Rate limiter in-memory per IP (maksimal 60 request/menit)
const ipCache = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string, limit: number = 60, windowMs: number = 60000): boolean {
  const now = Date.now();
  const entry = ipCache.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipCache.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count++;
  return true;
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const clientIp = (req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || 'client-ip';
  const ipStr = Array.isArray(clientIp) ? clientIp[0] : String(clientIp).split(',')[0].trim();
  if (!checkIpRateLimit(ipStr, 60, 60000)) {
    res.setHeader('Retry-After', '30');
    return res.status(429).json({ error: 'Terlalu banyak permintaan. Silakan tunggu 30 detik.' });
  }

  if (req.method === 'GET') {
    return res.status(200).json(eventsMemory);
  }

  if (req.method === 'POST') {
    const payload = req.body;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      if (payload.action === 'save' && payload.event && typeof payload.event === 'object' && typeof payload.event.id === 'string') {
        const ev = payload.event;
        if (typeof ev.title !== 'string' || !ev.title.trim() || typeof ev.event_date !== 'string' || !ev.event_date) {
          return res.status(400).json({ error: 'Judul dan tanggal agenda wajib diisi' });
        }
        const safeEvent = {
          id: ev.id.slice(0, 80),
          title: ev.title.slice(0, 160),
          category: typeof ev.category === 'string' ? ev.category.slice(0, 40) : 'Rutin',
          event_date: ev.event_date.slice(0, 40),
          points: typeof ev.points === 'number' && Number.isFinite(ev.points) ? Math.max(0, Math.round(ev.points)) : 100,
          qr_token: typeof ev.qr_token === 'string' ? ev.qr_token.slice(0, 60) : '',
          is_active: typeof ev.is_active === 'boolean' ? ev.is_active : true,
          require_location: Boolean(ev.require_location),
          target_lat: typeof ev.target_lat === 'number' ? ev.target_lat : -6.8362,
          target_lng: typeof ev.target_lng === 'number' ? ev.target_lng : 108.2275,
          radius_meters: typeof ev.radius_meters === 'number' ? Math.max(10, Math.min(10000, ev.radius_meters)) : 250,
          created_at: typeof ev.created_at === 'string' ? ev.created_at.slice(0, 40) : new Date().toISOString(),
        };
        const idx = eventsMemory.findIndex((e) => e.id === safeEvent.id);
        if (idx >= 0) {
          eventsMemory[idx] = { ...eventsMemory[idx], ...safeEvent };
        } else {
          eventsMemory.unshift(safeEvent);
        }
      } else if (payload.action === 'delete' && typeof payload.eventId === 'string') {
        eventsMemory = eventsMemory.filter((e) => e.id !== payload.eventId);
      } else if (payload.action === 'toggleLock' && typeof payload.eventId === 'string' && typeof payload.nextStatus === 'boolean') {
        eventsMemory = eventsMemory.map((e) =>
          e.id === payload.eventId ? { ...e, is_active: payload.nextStatus } : e
        );
      }
    }
    return res.status(200).json({ success: true, count: eventsMemory.length });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
