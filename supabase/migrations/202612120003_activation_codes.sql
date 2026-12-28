-- Kode aktivasi anggota belum aktif:
-- - kode dibuat database, plaintext hanya diakses RPC Super Admin murni
-- - berlaku 7 hari, salah 5 kali hangus
-- - verifikasi kode menerbitkan tiket 10 menit ber-hash yang terikat NPM
-- - signUp wajib menyertakan tiket valid; handle_new_user mengonsumsi tiket
-- - identitas resmi anggota adalah NPM; nim hanya kompatibilitas insert profil
-- - nomor WA tidak disimpan/diambil di sini; profiles.phone diisi setelah login

BEGIN;

-- ============================================================
-- 1. HELPER
-- ============================================================

CREATE OR REPLACE FUNCTION public.normalize_activation_npm(p_npm text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT upper(regexp_replace(COALESCE(p_npm, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.normalize_activation_code(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN length(s.clean) = 8
      THEN substr(s.clean, 1, 4) || '-' || substr(s.clean, 5, 4)
    ELSE ''
  END
  FROM (
    SELECT upper(regexp_replace(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g')) AS clean
  ) AS s;
$$;

CREATE OR REPLACE FUNCTION public.generate_activation_code_value()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_alphabet CONSTANT text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_result text := '';
  v_byte integer;
  v_pos integer;
BEGIN
  -- Rejection sampling: 31 karakter x 8 = 248, byte 248..255 dibuang.
  FOR v_pos IN 1..8 LOOP
    LOOP
      v_byte := get_byte(
        sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 0
      );
      EXIT WHEN v_byte < 248;
    END LOOP;
    v_result := v_result || substr(v_alphabet, (v_byte % 31) + 1, 1);
  END LOOP;
  RETURN substr(v_result, 1, 4) || '-' || substr(v_result, 5, 4);
END;
$$;

-- ============================================================
-- 2. TABEL KODE AKTIVASI & TIKET
-- ============================================================

CREATE TABLE IF NOT EXISTS public.activation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  npm text NOT NULL CHECK (length(npm) > 0),
  code text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  attempts smallint NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT NOW(),

  CONSTRAINT activation_codes_code_key UNIQUE (code),
  CONSTRAINT activation_codes_code_format_check CHECK (
    code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$'
  ),
  CONSTRAINT activation_codes_status_check CHECK (
    status IN ('active', 'used', 'revoked', 'expired')
  ),
  CONSTRAINT activation_codes_attempts_check CHECK (
    attempts BETWEEN 0 AND 5
  ),
  CONSTRAINT activation_codes_expiry_check CHECK (
    expires_at > created_at
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS activation_codes_one_active_per_npm_idx
  ON public.activation_codes (npm)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS activation_codes_status_expiry_idx
  ON public.activation_codes (status, expires_at);

CREATE TABLE IF NOT EXISTS public.activation_tickets (
  ticket_hash text PRIMARY KEY,
  npm text NOT NULL CHECK (length(npm) > 0),
  activation_code_id uuid NOT NULL
    REFERENCES public.activation_codes(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),

  CONSTRAINT activation_tickets_hash_check CHECK (
    ticket_hash ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT activation_tickets_expiry_check CHECK (
    expires_at > created_at
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS activation_tickets_one_unused_per_npm_idx
  ON public.activation_tickets (npm)
  WHERE used_at IS NULL;

CREATE INDEX IF NOT EXISTS activation_tickets_activation_code_id_idx
  ON public.activation_tickets (activation_code_id);

-- ============================================================
-- 3. RLS & REVOKE TABEL
-- ============================================================

ALTER TABLE public.activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activation_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.activation_codes
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON TABLE public.activation_tickets
  FROM PUBLIC, anon, authenticated;

-- ============================================================
-- 4. OTORISASI SUPER ADMIN MURNI
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_simak_superadmin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
  SELECT COALESCE(
    (auth.jwt() -> 'app_metadata') ->> 'simak_role',
    ''
  ) = 'superadmin';
$$;

-- ============================================================
-- 5. RPC SUPER ADMIN: LIST & GENERATE KODE
-- ============================================================

CREATE OR REPLACE FUNCTION public.superadmin_list_activation_codes()
RETURNS TABLE (
  id uuid,
  npm text,
  full_name text,
  code text,
  attempts smallint,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
BEGIN
  IF NOT public.is_simak_superadmin() THEN
    RAISE EXCEPTION 'Akses ditolak. Hanya Super Admin yang dapat melihat kode aktivasi.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    ac.id,
    ac.npm,
    COALESCE((
      SELECT am.full_name
      FROM public.authorized_members AS am
      WHERE public.normalize_activation_npm(am.npm) = ac.npm
      ORDER BY am.npm
      LIMIT 1
    ), 'Anggota GenBI') AS full_name,
    ac.code,
    ac.attempts,
    ac.expires_at,
    ac.created_at
  FROM public.activation_codes AS ac
  WHERE ac.status = 'active'
    AND ac.expires_at > NOW()
    AND NOT EXISTS (
      SELECT 1
      FROM public.profiles AS p
      WHERE public.normalize_activation_npm(p.npm) = ac.npm
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.authorized_members AS am
      WHERE am.is_claimed
        AND public.normalize_activation_npm(am.npm) = ac.npm
    )
  ORDER BY ac.created_at DESC, ac.npm;
END;
$$;

CREATE OR REPLACE FUNCTION public.superadmin_generate_activation_code(input_npm text)
RETURNS TABLE (
  id uuid,
  npm text,
  full_name text,
  code text,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_input_npm text;
  v_member public.authorized_members%ROWTYPE;
  v_member_npm text;
  v_code text;
  v_id uuid;
  v_expires timestamptz;
  v_try integer;
BEGIN
  IF NOT public.is_simak_superadmin() THEN
    RAISE EXCEPTION 'Akses ditolak. Hanya Super Admin yang dapat membuat kode aktivasi.'
      USING ERRCODE = '42501';
  END IF;

  v_input_npm := public.normalize_activation_npm(input_npm);
  IF v_input_npm = '' THEN
    RAISE EXCEPTION 'NPM wajib diisi.' USING ERRCODE = '22023';
  END IF;

  SELECT am.*
  INTO v_member
  FROM public.authorized_members AS am
  WHERE public.normalize_activation_npm(am.npm) = v_input_npm
  ORDER BY am.npm
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NPM tidak terdaftar dalam whitelist SK.' USING ERRCODE = 'P0001';
  END IF;

  v_member_npm := public.normalize_activation_npm(v_member.npm);

  IF v_member_npm = '' THEN
    RAISE EXCEPTION 'Data NPM anggota tidak valid.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_member.is_claimed OR EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE public.normalize_activation_npm(p.npm) = v_member_npm
  ) THEN
    RAISE EXCEPTION 'NPM ini sudah aktif. Kode aktivasi hanya untuk anggota belum aktif.'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.activation_codes AS ac
  SET status = 'expired'
  WHERE ac.npm = v_member_npm
    AND ac.status = 'active'
    AND ac.expires_at <= NOW();

  UPDATE public.activation_codes AS ac
  SET status = 'revoked',
      revoked_at = NOW()
  WHERE ac.npm = v_member_npm
    AND ac.status = 'active';

  DELETE FROM public.activation_tickets AS t
  WHERE t.npm = v_member_npm
    AND t.used_at IS NULL;

  v_expires := NOW() + INTERVAL '7 days';
  v_id := NULL;

  FOR v_try IN 1..10 LOOP
    v_code := public.generate_activation_code_value();
    v_id := NULL;

    INSERT INTO public.activation_codes (
      npm,
      code,
      expires_at,
      created_by
    )
    VALUES (
      v_member_npm,
      v_code,
      v_expires,
      auth.uid()
    )
    ON CONFLICT (code) DO NOTHING
    RETURNING id INTO v_id;

    EXIT WHEN v_id IS NOT NULL;
  END LOOP;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Gagal membuat kode aktivasi unik. Silakan coba lagi.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT
    ac.id,
    ac.npm,
    v_member.full_name,
    ac.code,
    ac.expires_at
  FROM public.activation_codes AS ac
  WHERE ac.id = v_id;
END;
$$;

-- ============================================================
-- 6. RPC VERIFIKASI KODE -> TIKET AKTIVASI
-- ============================================================

CREATE OR REPLACE FUNCTION public.verify_activation_code(
  input_npm text,
  input_code text
)
RETURNS TABLE (
  success boolean,
  message text,
  ticket text,
  npm text,
  full_name text,
  division text,
  role text,
  ticket_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_input_npm text;
  v_input_code text;
  v_member public.authorized_members%ROWTYPE;
  v_member_npm text;
  v_ac public.activation_codes%ROWTYPE;
  v_next_attempts smallint;
  v_ticket_raw text;
  v_ticket_hash text;
  v_ticket_expires timestamptz;
BEGIN
  v_input_npm := public.normalize_activation_npm(input_npm);
  v_input_code := public.normalize_activation_code(input_code);

  IF v_input_npm = '' THEN
    RETURN QUERY
    SELECT
      false,
      'NPM wajib diisi.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  SELECT am.*
  INTO v_member
  FROM public.authorized_members AS am
  WHERE public.normalize_activation_npm(am.npm) = v_input_npm
  ORDER BY am.npm
  LIMIT 1
  FOR SHARE;

  IF NOT FOUND THEN
    RETURN QUERY
    SELECT
      false,
      'NPM atau kode aktivasi tidak valid.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  v_member_npm := public.normalize_activation_npm(v_member.npm);

  IF v_member_npm = '' THEN
    RETURN QUERY
    SELECT
      false,
      'Data NPM anggota tidak valid.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  IF v_member.is_claimed OR EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE public.normalize_activation_npm(p.npm) = v_member_npm
  ) THEN
    RETURN QUERY
    SELECT
      false,
      'NPM ini sudah aktif. Silakan langsung masuk.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  SELECT ac.*
  INTO v_ac
  FROM public.activation_codes AS ac
  WHERE ac.npm = v_member_npm
    AND ac.status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY
    SELECT
      false,
      'NPM atau kode aktivasi tidak valid.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  IF v_ac.expires_at <= NOW() THEN
    UPDATE public.activation_codes AS ac
    SET status = 'expired'
    WHERE ac.id = v_ac.id;

    RETURN QUERY
    SELECT
      false,
      'Kode aktivasi sudah kedaluwarsa. Minta kode baru ke Super Admin.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  IF v_ac.attempts >= 5 THEN
    UPDATE public.activation_codes AS ac
    SET status = 'revoked',
        revoked_at = COALESCE(ac.revoked_at, NOW())
    WHERE ac.id = v_ac.id;

    RETURN QUERY
    SELECT
      false,
      'Kode aktivasi sudah hangus. Minta kode baru ke Super Admin.',
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::text,
      NULL::timestamptz;
    RETURN;
  END IF;

  IF v_input_code = '' OR v_input_code <> v_ac.code THEN
    v_next_attempts := (v_ac.attempts + 1)::smallint;

    IF v_next_attempts >= 5 THEN
      UPDATE public.activation_codes AS ac
      SET attempts = 5,
          status = 'revoked',
          revoked_at = NOW()
      WHERE ac.id = v_ac.id;

      DELETE FROM public.activation_tickets AS t
      WHERE t.npm = v_member_npm
        AND t.used_at IS NULL;

      RETURN QUERY
      SELECT
        false,
        'Kode aktivasi salah. Batas 5 percobaan habis; minta kode baru ke Super Admin.',
        NULL::text,
        NULL::text,
        NULL::text,
        NULL::text,
        NULL::text,
        NULL::timestamptz;
    ELSE
      UPDATE public.activation_codes AS ac
      SET attempts = v_next_attempts
      WHERE ac.id = v_ac.id;

      RETURN QUERY
      SELECT
        false,
        'Kode aktivasi salah. Sisa percobaan: ' || (5 - v_next_attempts)::text || '.',
        NULL::text,
        NULL::text,
        NULL::text,
        NULL::text,
        NULL::text,
        NULL::timestamptz;
    END IF;

    RETURN;
  END IF;

  DELETE FROM public.activation_tickets AS t
  WHERE t.npm = v_member_npm
    AND t.used_at IS NULL;

  v_ticket_raw := encode(
    sha256(
      convert_to(
        gen_random_uuid()::text || ':' || gen_random_uuid()::text,
        'UTF8'
      )
    ),
    'hex'
  );

  v_ticket_hash := encode(
    sha256(convert_to(v_ticket_raw, 'UTF8')),
    'hex'
  );

  v_ticket_expires := LEAST(
    NOW() + INTERVAL '10 minutes',
    v_ac.expires_at
  );

  INSERT INTO public.activation_tickets (
    ticket_hash,
    npm,
    activation_code_id,
    expires_at
  )
  VALUES (
    v_ticket_hash,
    v_member_npm,
    v_ac.id,
    v_ticket_expires
  );

  RETURN QUERY
  SELECT
    true,
    'Kode aktivasi valid.',
    v_ticket_raw,
    v_member_npm,
    v_member.full_name,
    v_member.division,
    COALESCE(v_member.role, 'member'),
    v_ticket_expires;
END;
$$;

-- ============================================================
-- 7. TRIGGER handle_new_user: WAJIB TIKET AKTIVASI
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ticket_raw text;
  v_ticket_hash text;
  v_ticket_lookup public.activation_tickets%ROWTYPE;
  v_ticket public.activation_tickets%ROWTYPE;
  v_ac public.activation_codes%ROWTYPE;
  v_member public.authorized_members%ROWTYPE;
  v_member_npm text;
BEGIN
  -- Tiket mentah hanya diterima dari metadata signUp tahap 2.
  v_ticket_raw := lower(
    btrim(COALESCE(NEW.raw_user_meta_data ->> 'activation_ticket', ''))
  );

  IF v_ticket_raw !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Tiket aktivasi tidak valid atau sudah tidak berlaku.'
      USING ERRCODE = '22023';
  END IF;

  v_ticket_hash := encode(
    sha256(convert_to(v_ticket_raw, 'UTF8')),
    'hex'
  );

  SELECT t.*
  INTO v_ticket_lookup
  FROM public.activation_tickets AS t
  WHERE t.ticket_hash = v_ticket_hash;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tiket aktivasi tidak valid atau sudah tidak berlaku.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_ticket_lookup.used_at IS NOT NULL
     OR v_ticket_lookup.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Tiket aktivasi sudah digunakan atau sudah kedaluwarsa.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Urutan lock konsisten: member -> activation_code -> ticket.
  SELECT am.*
  INTO v_member
  FROM public.authorized_members AS am
  WHERE public.normalize_activation_npm(am.npm) = v_ticket_lookup.npm
  ORDER BY am.npm
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tiket aktivasi tidak terhubung dengan anggota whitelist.'
      USING ERRCODE = 'P0001';
  END IF;

  v_member_npm := public.normalize_activation_npm(v_member.npm);

  IF v_member_npm = '' THEN
    RAISE EXCEPTION 'Data NPM anggota tidak valid.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_member_npm <> v_ticket_lookup.npm THEN
    RAISE EXCEPTION 'Identitas NPM tiket aktivasi tidak valid.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT ac.*
  INTO v_ac
  FROM public.activation_codes AS ac
  WHERE ac.id = v_ticket_lookup.activation_code_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kode aktivasi sumber tiket tidak ditemukan.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_ac.npm <> v_member_npm
     OR v_ac.status <> 'active'
     OR v_ac.expires_at <= NOW()
     OR v_ac.attempts >= 5 THEN
    RAISE EXCEPTION 'Kode aktivasi sumber tiket sudah tidak berlaku.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT t.*
  INTO v_ticket
  FROM public.activation_tickets AS t
  WHERE t.ticket_hash = v_ticket_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tiket aktivasi tidak ditemukan.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_ticket.used_at IS NOT NULL
     OR v_ticket.expires_at <= NOW()
     OR v_ticket.npm <> v_member_npm
     OR v_ticket.activation_code_id <> v_ac.id THEN
    RAISE EXCEPTION 'Tiket aktivasi sudah digunakan atau sudah kedaluwarsa.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Jangan hapus/timpa profil aktif. Tolak aktivasi ulang.
  IF v_member.is_claimed OR EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE public.normalize_activation_npm(p.npm) = v_member_npm
  ) THEN
    RAISE EXCEPTION 'NPM ini sudah aktif dan tidak dapat diaktivasi ulang.'
      USING ERRCODE = '23505';
  END IF;

  -- full_name, division, role berasal dari whitelist resmi, bukan metadata klien.
  -- phone sengaja NULL: diisi sendiri oleh anggota setelah login.
  -- nim tetap diisi v_member_npm untuk kompatibilitas kolom lama.
  INSERT INTO public.profiles (
    id,
    npm,
    nim,
    email,
    full_name,
    division,
    role,
    phone,
    is_activated
  )
  VALUES (
    NEW.id,
    v_member_npm,
    v_member_npm,
    NEW.email,
    v_member.full_name,
    v_member.division,
    COALESCE(v_member.role, 'member'),
    NULL,
    TRUE
  );

  UPDATE public.activation_tickets AS t
  SET used_at = NOW()
  WHERE t.ticket_hash = v_ticket_hash
    AND t.used_at IS NULL;

  UPDATE public.activation_codes AS ac
  SET status = 'used',
      used_at = NOW()
  WHERE ac.id = v_ac.id
    AND ac.status = 'active';

  DELETE FROM public.activation_tickets AS t
  WHERE t.npm = v_member_npm
    AND t.used_at IS NULL;

  UPDATE public.authorized_members AS am
  SET is_claimed = TRUE
  WHERE public.normalize_activation_npm(am.npm) = v_member_npm;

  -- Hapus key activation_ticket dari metadata auth setelah tiket dikonsumsi.
  UPDATE auth.users AS u
  SET raw_user_meta_data =
    COALESCE(u.raw_user_meta_data, '{}'::jsonb) - 'activation_ticket'
  WHERE u.id = NEW.id;

  RETURN NEW;
END;
$$;

-- Trigger on_auth_user_created yang sudah ada tetap dipakai; tidak diubah.
-- Trigger on_auth_user_auto_confirm / auto_confirm_user() juga tidak diubah.

-- ============================================================
-- 8. GRANT/REVOKE FUNGSI
-- ============================================================

-- Helper internal: tidak dapat dipanggil langsung lewat API.
REVOKE ALL ON FUNCTION public.normalize_activation_npm(text)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.normalize_activation_code(text)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.generate_activation_code_value()
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_simak_superadmin()
  FROM PUBLIC, anon, authenticated;

-- RPC Super Admin murni: authenticated boleh memanggil,
-- tetapi otorisasi JWT superadmin dicek di dalam fungsi.
REVOKE ALL ON FUNCTION public.superadmin_list_activation_codes()
  FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.superadmin_generate_activation_code(text)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.superadmin_list_activation_codes()
  TO authenticated;

GRANT EXECUTE ON FUNCTION public.superadmin_generate_activation_code(text)
  TO authenticated;

-- Verifikasi kode tahap 1 dipanggil sebelum login.
REVOKE ALL ON FUNCTION public.verify_activation_code(text, text)
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.verify_activation_code(text, text)
  TO anon, authenticated;

COMMIT;
