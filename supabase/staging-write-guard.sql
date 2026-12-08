-- Staging only. Switch the member client to submit_attendance before applying.
-- Admin operations require an authenticated, operator-provisioned simak_role claim.
BEGIN;

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.simak_staff_can_write()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    auth.uid() IS NOT NULL
      AND auth.jwt() -> 'app_metadata' ->> 'simak_role' IN ('admin', 'superadmin'),
    false
  );
$$;

-- Restrictive policies are ANDed with the existing permissive policies.
-- Separate policies preserve read behavior during validation of the new write path.
CREATE POLICY simak_event_insert_guard ON public.events AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (public.simak_staff_can_write());
CREATE POLICY simak_event_update_guard ON public.events AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated USING (public.simak_staff_can_write())
  WITH CHECK (public.simak_staff_can_write());
CREATE POLICY simak_event_delete_guard ON public.events AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (public.simak_staff_can_write());

CREATE POLICY simak_roster_insert_guard ON public.authorized_members AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (public.simak_staff_can_write());
CREATE POLICY simak_roster_update_guard ON public.authorized_members AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated USING (public.simak_staff_can_write())
  WITH CHECK (public.simak_staff_can_write());
CREATE POLICY simak_roster_delete_guard ON public.authorized_members AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (public.simak_staff_can_write());

CREATE POLICY simak_attendance_insert_guard ON public.attendances AS RESTRICTIVE
  FOR INSERT TO anon, authenticated WITH CHECK (
    public.simak_staff_can_write() OR (
      user_id = auth.uid() AND verified IS FALSE
      AND status IN ('izin', 'sakit', 'delegasi') AND rejection_reason IS NULL
    )
  );
CREATE POLICY simak_attendance_update_guard ON public.attendances AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated USING (public.simak_staff_can_write())
  WITH CHECK (public.simak_staff_can_write());
CREATE POLICY simak_attendance_delete_guard ON public.attendances AS RESTRICTIVE
  FOR DELETE TO anon, authenticated USING (public.simak_staff_can_write());

COMMIT;
