// @ts-nocheck
import type { VercelRequest, VercelResponse } from '@vercel/node';

// Kosong secara default agar klien selalu menggunakan /evaluations-cloud.json & Supabase sebagai sumber resmi
let evaluationsMemory: any[] = [];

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
    return res.status(200).json(evaluationsMemory);
  }

  if (req.method === 'POST') {
    const rawBody = req.body;
    if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
      const payload = rawBody.evaluation && typeof rawBody.evaluation === 'object' ? rawBody.evaluation : rawBody;
      const targetNpm = String(payload.npm || payload.nim || payload.user_id || '').trim().toLowerCase();
      if (targetNpm && !['__proto__', 'constructor', 'prototype'].includes(targetNpm)) {
        const safePayload: Record<string, any> = {
          user_id: typeof payload.user_id === 'string' ? payload.user_id.slice(0, 80) : undefined,
          npm: typeof payload.npm === 'string' ? payload.npm.replace(/\D/g, '').slice(0, 20) : undefined,
          nim: typeof payload.nim === 'string' ? payload.nim.replace(/\D/g, '').slice(0, 20) : undefined,
          total_points: typeof payload.total_points === 'number' && Number.isFinite(payload.total_points)
            ? Math.max(0, Math.round(payload.total_points))
            : undefined,
          total_hadir: typeof payload.total_hadir === 'number' ? Math.max(0, Math.round(payload.total_hadir)) : undefined,
          total_izin: typeof payload.total_izin === 'number' ? Math.max(0, Math.round(payload.total_izin)) : undefined,
          total_sakit: typeof payload.total_sakit === 'number' ? Math.max(0, Math.round(payload.total_sakit)) : undefined,
          total_alfa: typeof payload.total_alfa === 'number' ? Math.max(0, Math.round(payload.total_alfa)) : undefined,
          attendance_percentage: typeof payload.attendance_percentage === 'number' ? Math.min(100, Math.max(0, payload.attendance_percentage)) : undefined,
          predicate: typeof payload.predicate === 'string' ? payload.predicate.slice(0, 40) : undefined,
        };
        Object.keys(safePayload).forEach((k) => safePayload[k] === undefined && delete safePayload[k]);

        const idx = evaluationsMemory.findIndex(
          (m) =>
            String(m.npm || m.nim || '').trim().toLowerCase() === targetNpm ||
            (safePayload.user_id && m.user_id === safePayload.user_id)
        );
        if (idx >= 0) {
          evaluationsMemory[idx] = { ...evaluationsMemory[idx], ...safePayload };
        } else if (safePayload.npm || safePayload.user_id) {
          evaluationsMemory.push(safePayload);
        }
        evaluationsMemory.sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
      }
    }
    return res.status(200).json({ success: true, count: evaluationsMemory.length });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
