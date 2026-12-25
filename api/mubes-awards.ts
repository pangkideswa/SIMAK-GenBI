// @ts-nocheck
import type { VercelRequest, VercelResponse } from '@vercel/node';

let awardsStateMemory: any = {
  isPublished: false,
  isVotingOpen: false,
  academicYear: "2026/2027",
  winners: {
    "bph-terbaik": {
      id: "bph-terbaik",
      categoryTitle: "BPH Terbaik",
      categorySubtitle: "Dipilih secara demokratis melalui voting seluruh anggota & Kadiv",
      winnerName: "Muhamad Agung Aprizal",
      winnerDivision: "BPH",
      winnerRole: "BPH",
      notes: "Dedikasi tinggi dalam manajemen operasional dan digitalisasi sistem SIMAK GENBI"
    },
    "kadiv-terbaik": {
      id: "kadiv-terbaik",
      categoryTitle: "Kepala Divisi Terbaik",
      categorySubtitle: "Kepemimpinan dan pembinaan divisi paling berdedikasi",
      winnerName: "Siti Rahmawati",
      winnerDivision: "Pendidikan",
      winnerRole: "kadiv",
      notes: "Kepemimpinan yang responsif dan konsisten mengayomi anggota divisi"
    },
    "proker-terbaik": {
      id: "proker-terbaik",
      categoryTitle: "Program of the Year",
      categorySubtitle: "Program kerja paling berdampak positif dan sukses terlaksana",
      winnerName: "Sosialisasi Cinta Bangga Paham (CBP) Rupiah",
      winnerDivision: "Publikasi dan Sosialisasi",
      notes: "Kolaborasi sukses bersama SMA di Majalengka dengan partisipasi peserta maksimal"
    },
    "inspiring-member": {
      id: "inspiring-member",
      categoryTitle: "Most Inspiring Member",
      categorySubtitle: "Inisiatif, loyalitas, dan kontribusi nyata yang menginspirasi",
      winnerName: "Deden Kurniawan",
      winnerDivision: "Publikasi dan Sosialisasi",
      notes: "Keteladanan tinggi dalam publikasi kreatif dan semangat kolaborasi"
    },
    "anggota-terbaik": {
      id: "anggota-terbaik",
      categoryTitle: "Anggota Terbaik",
      categorySubtitle: "Kombinasi integritas kepribadian dan keaktifan organisasi",
      winnerName: "Fajar Pratama",
      winnerDivision: "Lingkungan Hidup",
      notes: "Integritas tinggi, ramah, dan selalu siap berkontribusi pada kegiatan GenBI"
    },
    "anggota-paling-aktif": {
      id: "anggota-paling-aktif",
      categoryTitle: "Anggota Paling Aktif",
      categorySubtitle: "Akumulasi skor poin kehadiran dan keaktifan tertinggi di sistem",
      winnerName: "Nadia Putri",
      winnerDivision: "Pengabdian Masyarakat",
      notes: "Perolehan poin keaktifan tertinggi dengan tingkat kehadiran 100%"
    },
    "best-division": {
      id: "best-division",
      categoryTitle: "Best Division of the Year",
      categorySubtitle: "Divisi paling produktif dengan pencapaian target proker terbaik",
      winnerName: "Publikasi dan Sosialisasi",
      winnerDivision: "Publikasi dan Sosialisasi",
      notes: "Pengelolaan kanal media sosial dan peliputan kegiatan terstruktur dan masif"
    },
    "divisi-terkompak": {
      id: "divisi-terkompak",
      categoryTitle: "Divisi Terkompak",
      categorySubtitle: "Kekompakan tim divisi dengan persentase kehadiran paling solid",
      winnerName: "Pengabdian Masyarakat",
      winnerDivision: "Pengabdian Masyarakat",
      notes: "Tingkat kehadiran 100% pada setiap agenda wajib dan kepedulian sosial yang konsisten"
    }
  },
  bphVotes: {},
  voterNpms: []
};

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
    return res.status(200).json(awardsStateMemory);
  }

  if (req.method === 'POST') {
    const payload = req.body;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const nextState: Record<string, any> = { ...awardsStateMemory };
      if (typeof payload.isPublished === 'boolean') nextState.isPublished = payload.isPublished;
      if (typeof payload.isVotingOpen === 'boolean') nextState.isVotingOpen = payload.isVotingOpen;
      if (typeof payload.publishedAt === 'string') nextState.publishedAt = payload.publishedAt.slice(0, 40);
      if (typeof payload.academicYear === 'string') nextState.academicYear = payload.academicYear.slice(0, 20);
      if (Array.isArray(payload.voterNpms)) {
        nextState.voterNpms = Array.from(
          new Set(
            payload.voterNpms
              .filter((v: any) => typeof v === 'string' && v.trim())
              .map((v: string) => v.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20))
          )
        );
      }
      if (payload.bphVotes && typeof payload.bphVotes === 'object' && !Array.isArray(payload.bphVotes)) {
        const cleanVotes: Record<string, number> = {};
        for (const [k, v] of Object.entries(payload.bphVotes)) {
          if (['__proto__', 'constructor', 'prototype'].includes(k)) continue;
          const cleanK = k.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
          const count = Number(v);
          if (cleanK && Number.isFinite(count) && count >= 0) {
            cleanVotes[cleanK] = Math.round(count);
          }
        }
        nextState.bphVotes = cleanVotes;
      }
      if (payload.winners && typeof payload.winners === 'object' && !Array.isArray(payload.winners)) {
        const cleanWinners: Record<string, any> = { ...(awardsStateMemory.winners || {}) };
        for (const [catId, winVal] of Object.entries(payload.winners)) {
          if (['__proto__', 'constructor', 'prototype'].includes(catId) || !winVal || typeof winVal !== 'object') continue;
          const w: any = winVal;
          cleanWinners[catId] = {
            id: catId,
            categoryTitle: typeof w.categoryTitle === 'string' ? w.categoryTitle.slice(0, 100) : catId,
            categorySubtitle: typeof w.categorySubtitle === 'string' ? w.categorySubtitle.slice(0, 200) : '',
            winnerName: typeof w.winnerName === 'string' ? w.winnerName.slice(0, 120) : '',
            winnerNpm: typeof w.winnerNpm === 'string' ? w.winnerNpm.replace(/\D/g, '').slice(0, 20) : undefined,
            winnerDivision: typeof w.winnerDivision === 'string' ? w.winnerDivision.slice(0, 80) : undefined,
            winnerRole: typeof w.winnerRole === 'string' ? w.winnerRole.slice(0, 40) : undefined,
            notes: typeof w.notes === 'string' ? w.notes.slice(0, 240) : undefined,
            updatedAt: typeof w.updatedAt === 'string' ? w.updatedAt.slice(0, 40) : undefined,
          };
        }
        nextState.winners = cleanWinners;
      }
      awardsStateMemory = nextState;
    }
    return res.status(200).json({
      success: true,
      isPublished: Boolean(awardsStateMemory.isPublished),
      isVotingOpen: Boolean(awardsStateMemory.isVotingOpen),
    });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
