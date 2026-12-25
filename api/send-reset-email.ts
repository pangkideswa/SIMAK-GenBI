// @ts-nocheck

const ipRequests = new Map();
const emailRequests = new Map();

function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || '';
  const value = Array.isArray(forwarded) ? forwarded[0] : String(forwarded);
  return value.split(',')[0].trim() || 'unknown';
}

function allowIp(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const maxRequests = 10;
  const recent = (ipRequests.get(ip) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxRequests) return false;
  recent.push(now);
  ipRequests.set(ip, recent);
  if (ipRequests.size > 5000) ipRequests.clear();
  return true;
}

function allowEmail(email) {
  const now = Date.now();
  const cooldownMs = 60 * 1000;
  const last = emailRequests.get(email) || 0;
  if (now - last < cooldownMs) return false;
  emailRequests.set(email, now);
  if (emailRequests.size > 5000) emailRequests.clear();
  return true;
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return {};
}

function getAdminKeyIssue(key) {
  if (key.startsWith('sb_publishable_')) return 'publishable';
  if (key.startsWith('sb_secret_')) return null;
  if (key.startsWith('eyJ')) {
    try {
      const payloadPart = key.split('.')[1] || '';
      const normalized = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
      const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      if (payload?.role && payload.role !== 'service_role') return `jwt_${payload.role}`;
      return null;
    } catch {
      return 'invalid_jwt';
    }
  }
  if (key.startsWith('sb_')) return 'unknown_sb_key';
  return null;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    if (char === '&') return '&amp;';
    if (char === '<') return '&lt;';
    if (char === '>') return '&gt;';
    if (char === '"') return '&quot;';
    return '&#39;';
  });
}

function buildResetEmail(actionLink) {
  const safeLink = escapeHtml(actionLink);
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:28px;color:#0f172a;line-height:1.6">
      <h2 style="margin:0 0 16px;font-size:20px;color:#1d4ed8">Atur Ulang PIN / Password SIMAK GENBI</h2>
      <p style="margin:0 0 12px">Halo,</p>
      <p style="margin:0 0 20px">Kami menerima permintaan untuk mengatur ulang PIN atau password akun SIMAK GENBI Anda. Klik tombol di bawah ini untuk membuat PIN/password baru:</p>
      <p style="margin:0 0 22px">
        <a href="${safeLink}" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold">Buat PIN / Password Baru</a>
      </p>
      <p style="margin:0 0 8px;font-size:13px;color:#475569">Jika tombol tidak berfungsi, salin tautan berikut ke browser Anda:</p>
      <p style="margin:0 0 22px;font-size:12px;word-break:break-all;color:#2563eb">${safeLink}</p>
      <p style="margin:0 0 12px;font-size:13px;color:#475569">Abaikan email ini jika Anda tidak merasa meminta pengaturan ulang PIN/password.</p>
      <p style="margin:20px 0 0;font-size:13px;font-weight:bold;color:#0f172a">SIMAK GENBI<br />Komisariat Universitas Majalengka</p>
    </div>
  `;
  const text = [
    'Atur Ulang PIN / Password SIMAK GENBI',
    '',
    'Halo,',
    '',
    'Kami menerima permintaan untuk mengatur ulang PIN atau password akun SIMAK GENBI Anda.',
    'Buka tautan berikut untuk membuat PIN/password baru:',
    actionLink,
    '',
    'Abaikan email ini jika Anda tidak merasa meminta pengaturan ulang PIN/password.',
    '',
    'SIMAK GENBI - Komisariat Universitas Majalengka',
  ].join('\n');
  return { html, text };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ code: 'method_not_allowed', error: 'Metode tidak diizinkan.' });
  }

  const ip = getClientIp(req);
  if (!allowIp(ip)) {
    return res.status(429).json({
      code: 'rate_limited',
      error: 'Terlalu banyak permintaan reset. Silakan coba lagi beberapa menit lagi.',
    });
  }

  const body = parseBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ code: 'invalid_email', error: 'Alamat email tidak valid.' });
  }

  if (!allowEmail(email)) {
    return res.status(429).json({
      code: 'rate_limited',
      error: 'Permintaan reset untuk email ini baru saja dikirim. Silakan tunggu 60 detik.',
    });
  }

  const resendApiKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM_EMAIL || process.env.RESEND_FROM || 'SIMAK GENBI <noreply@simakgenbi.web.id>';
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    '';

  if (!resendApiKey || !supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      code: 'config_error',
      error: 'Konfigurasi server email belum lengkap. Hubungi Super Admin.',
    });
  }

  const keyIssue = getAdminKeyIssue(serviceRoleKey);
  if (keyIssue) {
    console.error('[send-reset-email] Invalid Supabase admin key type:', keyIssue);
    return res.status(500).json({
      code: 'config_error',
      error:
        keyIssue === 'publishable'
          ? 'SUPABASE_SERVICE_ROLE_KEY berisi publishable key. Gunakan secret key (sb_secret_...) atau legacy service_role key.'
          : keyIssue === 'jwt_anon'
            ? 'SUPABASE_SERVICE_ROLE_KEY berisi anon key. Gunakan service_role key, bukan anon key.'
            : 'SUPABASE_SERVICE_ROLE_KEY bukan key admin Supabase yang valid. Gunakan secret key (sb_secret_...) atau legacy service_role key.',
      detail: `key_type:${keyIssue}`,
    });
  }

  const requestOrigin = String(req.headers?.origin || '').replace(/\/+$/, '');
  const appUrl = (process.env.APP_URL || requestOrigin || 'https://simakgenbi.web.id').replace(/\/+$/, '');

  try {
    const adminHeaders = {
      apikey: serviceRoleKey,
      'Content-Type': 'application/json',
    };
    if (!serviceRoleKey.startsWith('sb_')) {
      adminHeaders.Authorization = `Bearer ${serviceRoleKey}`;
    }

    const linkResponse = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        type: 'recovery',
        email,
        redirect_to: appUrl,
      }),
    });

    const linkData = await linkResponse.json().catch(() => null);
    if (!linkResponse.ok) {
      const message = String(
        linkData?.msg || linkData?.error_description || linkData?.message || linkData?.error || ''
      );
      const upstreamCode = String(linkData?.error_code || linkData?.code || '');
      const isUserNotFound =
        linkResponse.status === 404 &&
        Boolean(linkData) &&
        (/user.*not.*found|not.*found/i.test(message) ||
          upstreamCode.toLowerCase() === 'user_not_found' ||
          String(linkData?.code || '') === '404');

      if (isUserNotFound) {
        return res.status(404).json({
          code: 'user_not_found',
          error: 'Email belum terdaftar atau akun belum diaktivasi. Periksa kembali email Anda.',
        });
      }

      const isAuthIssue =
        linkResponse.status === 401 ||
        linkResponse.status === 403 ||
        /invalid api key|bad_jwt|invalid_jwt|unauthorized|invalid.*credential/i.test(message);
      console.error(
        '[send-reset-email] Supabase generate_link failed:',
        linkResponse.status,
        upstreamCode,
        message
      );
      return res.status(502).json({
        code: isAuthIssue ? 'supabase_auth_failed' : 'link_failed',
        error: isAuthIssue
          ? 'Kunci admin Supabase ditolak. Periksa SUPABASE_SERVICE_ROLE_KEY di Vercel.'
          : 'Gagal membuat tautan reset password. Coba lagi beberapa saat lagi.',
        detail: `${upstreamCode} ${message}`.trim().slice(0, 300),
      });
    }

    const actionLink = linkData?.action_link || linkData?.properties?.action_link;
    if (!actionLink) {
      console.error('[send-reset-email] Supabase generate_link returned no action_link');
      return res.status(502).json({
        code: 'link_failed',
        error: 'Tautan reset password tidak dapat dibuat. Periksa SUPABASE_URL di Vercel.',
        detail: 'action_link missing',
      });
    }

    const { html, text } = buildResetEmail(actionLink);
    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [email],
        subject: 'Atur Ulang PIN / Password SIMAK GENBI',
        html,
        text,
      }),
    });

    const resendData = await resendResponse.json().catch(() => null);
    if (!resendResponse.ok) {
      console.error('[send-reset-email] Resend failed:', resendResponse.status, resendData);
      const resendMessage = String(
        resendData?.message || resendData?.error?.message || resendData?.error || ''
      );
      return res.status(502).json({
        code: 'delivery_failed',
        error: 'Email reset gagal dikirim lewat layanan Resend. Coba lagi beberapa saat atau hubungi Super Admin.',
        detail: resendMessage.slice(0, 300),
      });
    }

    return res.status(200).json({ success: true, id: resendData?.id || null });
  } catch (err) {
    console.error('[send-reset-email] Unexpected error:', err?.message || err);
    return res.status(500).json({
      code: 'server_error',
      error: 'Terjadi kesalahan saat memproses reset password. Coba lagi beberapa saat lagi.',
    });
  }
}
