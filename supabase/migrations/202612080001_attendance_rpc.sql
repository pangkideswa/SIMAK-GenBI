-- Additive migration. Existing clients can continue to use their current paths.
BEGIN;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS attendance_opens_at timestamptz,
  ADD COLUMN IF NOT EXISTS attendance_closes_at timestamptz,
  ADD COLUMN IF NOT EXISTS attendance_invite_only boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.event_attendance_eligibility (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, user_id)
);

ALTER TABLE public.event_attendance_eligibility ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_attendance_eligibility FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_attendance(
  p_token text,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL
)
RETURNS TABLE(attendance_id uuid, event_id uuid, scanned_at timestamptz, already_recorded boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_event public.events%ROWTYPE;
  v_attendance public.attendances%ROWTYPE;
  v_distance double precision;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = v_user AND p.is_activated AND p.role IN ('member', 'kadiv', 'admin')
  ) THEN
    RAISE EXCEPTION 'Akun tidak dapat mengikuti presensi.' USING ERRCODE = '42501';
  END IF;

  IF p_token IS NULL OR length(p_token) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Token presensi tidak valid.' USING ERRCODE = '22023';
  END IF;

  SELECT e.* INTO v_event
  FROM public.events AS e
  WHERE e.qr_token = btrim(p_token)
    AND e.category <> 'mubes-system'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token presensi tidak valid.' USING ERRCODE = '22023';
  END IF;

  SELECT a.* INTO v_attendance
  FROM public.attendances AS a
  WHERE a.event_id = v_event.id AND a.user_id = v_user;
  IF FOUND THEN
    IF v_attendance.status = 'hadir' AND v_attendance.verified THEN
      RETURN QUERY SELECT v_attendance.id, v_event.id, v_attendance.scanned_at, true;
      RETURN;
    END IF;
    RAISE EXCEPTION 'Agenda ini sudah memiliki catatan presensi lain.'
      USING ERRCODE = '23505';
  END IF;

  IF NOT v_event.is_active
    OR v_event.attendance_opens_at IS NULL
    OR v_event.attendance_closes_at IS NULL
    OR clock_timestamp() < v_event.attendance_opens_at
    OR clock_timestamp() >= v_event.attendance_closes_at THEN
    RAISE EXCEPTION 'Sesi presensi belum dibuka atau sudah ditutup.' USING ERRCODE = '22023';
  END IF;

  IF v_event.attendance_invite_only AND NOT EXISTS (
    SELECT 1 FROM public.event_attendance_eligibility AS eligible
    WHERE eligible.event_id = v_event.id AND eligible.user_id = v_user
  ) THEN
    RAISE EXCEPTION 'Akun tidak terdaftar untuk agenda ini.' USING ERRCODE = '42501';
  END IF;

  IF v_event.require_location THEN
    IF p_lat IS NULL OR p_lng IS NULL
      OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
      OR v_event.target_lat IS NULL OR v_event.target_lat NOT BETWEEN -90 AND 90
      OR v_event.target_lng IS NULL OR v_event.target_lng NOT BETWEEN -180 AND 180
      OR v_event.radius_meters IS NULL OR v_event.radius_meters <= 0 THEN
      RAISE EXCEPTION 'Lokasi presensi tidak valid.' USING ERRCODE = '22023';
    END IF;
    v_distance := 12742000 * asin(sqrt(least(1.0,
      power(sin(radians(p_lat - v_event.target_lat) / 2), 2) +
      cos(radians(v_event.target_lat)) * cos(radians(p_lat)) *
      power(sin(radians(p_lng - v_event.target_lng) / 2), 2)
    )));
    IF v_distance > v_event.radius_meters THEN
      RAISE EXCEPTION 'Lokasi berada di luar radius presensi.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.attendances AS a (event_id, user_id, status, verified)
  VALUES (v_event.id, v_user, 'hadir', true)
  ON CONFLICT ON CONSTRAINT uq_event_user DO NOTHING
  RETURNING a.* INTO v_attendance;

  IF FOUND THEN
    RETURN QUERY SELECT v_attendance.id, v_event.id, v_attendance.scanned_at, false;
    RETURN;
  END IF;

  SELECT a.* INTO v_attendance
  FROM public.attendances AS a
  WHERE a.event_id = v_event.id AND a.user_id = v_user;
  IF NOT FOUND OR v_attendance.status <> 'hadir' OR NOT v_attendance.verified THEN
    RAISE EXCEPTION 'Agenda ini sudah memiliki catatan presensi lain.'
      USING ERRCODE = '23505';
  END IF;
  RETURN QUERY SELECT v_attendance.id, v_event.id, v_attendance.scanned_at, true;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_attendance(text, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_attendance(text, double precision, double precision) TO authenticated;

COMMIT;
