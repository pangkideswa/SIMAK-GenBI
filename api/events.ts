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
    if (payload && payload.action === 'save' && payload.event) {
      const idx = eventsMemory.findIndex((e) => e.id === payload.event.id);
      if (idx >= 0) {
        eventsMemory[idx] = { ...eventsMemory[idx], ...payload.event };
      } else {
        eventsMemory.unshift(payload.event);
      }
    } else if (payload && payload.action === 'delete' && payload.eventId) {
      eventsMemory = eventsMemory.filter((e) => e.id !== payload.eventId);
    } else if (payload && payload.action === 'toggleLock' && payload.eventId) {
      eventsMemory = eventsMemory.map((e) =>
        e.id === payload.eventId ? { ...e, is_active: payload.nextStatus } : e
      );
    }
    return res.status(200).json({ success: true, count: eventsMemory.length });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
