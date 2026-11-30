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
    if (rawBody && typeof rawBody === 'object') {
      const payload = rawBody.evaluation || rawBody;
      const targetNpm = String(payload.npm || payload.nim || payload.user_id || '').trim().toLowerCase();
      if (targetNpm) {
        // Skala poin maksimal 100
        if (typeof payload.total_points === 'number') {
          payload.total_points = Math.min(100, Math.max(0, payload.total_points));
        }
        // Sanitasi identitas demo
        const rawName = String(payload.full_name || payload.fullName || '').toLowerCase();
        if (rawName.includes('pangki') || targetNpm === '2414101078') {
          payload.full_name = 'Ahmad Fauzi';
          payload.fullName = 'Ahmad Fauzi';
          payload.avatar_url = null;
        }

        const idx = evaluationsMemory.findIndex(
          (m) =>
            String(m.npm || m.nim || '').trim().toLowerCase() === targetNpm ||
            m.user_id === payload.user_id
        );
        if (idx >= 0) {
          evaluationsMemory[idx] = { ...evaluationsMemory[idx], ...payload };
        } else {
          evaluationsMemory.push(payload);
        }
        evaluationsMemory.sort((a, b) => (b.total_points || 0) - (a.total_points || 0));
      }
    }
    return res.status(200).json({ success: true, count: evaluationsMemory.length });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
