BEGIN;

CREATE OR REPLACE FUNCTION public.is_simak_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    COALESCE(auth.jwt() -> 'app_metadata' ->> 'simak_role', '') = 'superadmin'
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_same_division_kadiv(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles actor
    JOIN public.profiles target ON target.id = target_user_id
    WHERE actor.id = auth.uid()
      AND actor.role = 'kadiv'
      AND actor.division <> 'BPH'
      AND actor.division = target.division
  );
$$;

REVOKE ALL ON FUNCTION public.is_simak_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_same_division_kadiv(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_simak_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_same_division_kadiv(uuid) TO authenticated;

-- Whitelist hanya boleh diubah oleh BPH/superadmin. SELECT tetap dipertahankan
-- karena alur aktivasi akun lama masih membacanya sebelum pengguna login.
DROP POLICY IF EXISTS "authorized_members_all_policy" ON public.authorized_members;
DROP POLICY IF EXISTS "authorized_members_insert_staff" ON public.authorized_members;
DROP POLICY IF EXISTS "authorized_members_update_staff" ON public.authorized_members;
DROP POLICY IF EXISTS "authorized_members_delete_staff" ON public.authorized_members;

CREATE POLICY "authorized_members_insert_staff"
ON public.authorized_members FOR INSERT TO authenticated
WITH CHECK (public.is_simak_admin());

CREATE POLICY "authorized_members_update_staff"
ON public.authorized_members FOR UPDATE TO authenticated
USING (public.is_simak_admin())
WITH CHECK (public.is_simak_admin());

CREATE POLICY "authorized_members_delete_staff"
ON public.authorized_members FOR DELETE TO authenticated
USING (public.is_simak_admin());

-- Agenda dapat dibaca semua pengguna, tetapi hanya BPH/superadmin yang dapat
-- membuat, mengubah, membuka sesi, atau menghapusnya.
DROP POLICY IF EXISTS "events_all_policy" ON public.events;
DROP POLICY IF EXISTS "events_insert_policy" ON public.events;
DROP POLICY IF EXISTS "events_update_policy" ON public.events;
DROP POLICY IF EXISTS "events_delete_policy" ON public.events;
DROP POLICY IF EXISTS "events_insert_staff" ON public.events;
DROP POLICY IF EXISTS "events_update_staff" ON public.events;
DROP POLICY IF EXISTS "events_delete_staff" ON public.events;

CREATE POLICY "events_insert_staff"
ON public.events FOR INSERT TO authenticated
WITH CHECK (public.is_simak_admin());

CREATE POLICY "events_update_staff"
ON public.events FOR UPDATE TO authenticated
USING (public.is_simak_admin())
WITH CHECK (public.is_simak_admin());

CREATE POLICY "events_delete_staff"
ON public.events FOR DELETE TO authenticated
USING (public.is_simak_admin());

-- Anggota hanya mengakses presensinya sendiri. BPH dapat mengakses seluruh
-- presensi. Kadiv hanya dapat mengelola presensi anggota di divisi yang sama.
DROP POLICY IF EXISTS "attendances_all_policy" ON public.attendances;
DROP POLICY IF EXISTS "attendances_select_policy" ON public.attendances;
DROP POLICY IF EXISTS "attendances_insert_policy" ON public.attendances;
DROP POLICY IF EXISTS "attendances_update_policy" ON public.attendances;
DROP POLICY IF EXISTS "attendances_delete_policy" ON public.attendances;
DROP POLICY IF EXISTS "attendances_select_scoped" ON public.attendances;
DROP POLICY IF EXISTS "attendances_insert_own_or_staff" ON public.attendances;
DROP POLICY IF EXISTS "attendances_update_scoped" ON public.attendances;
DROP POLICY IF EXISTS "attendances_delete_scoped" ON public.attendances;

CREATE POLICY "attendances_select_scoped"
ON public.attendances FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR public.is_simak_admin()
  OR public.is_same_division_kadiv(user_id)
);

CREATE POLICY "attendances_insert_own_or_staff"
ON public.attendances FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  OR public.is_simak_admin()
  OR public.is_same_division_kadiv(user_id)
);

CREATE POLICY "attendances_update_scoped"
ON public.attendances FOR UPDATE TO authenticated
USING (
  public.is_simak_admin()
  OR public.is_same_division_kadiv(user_id)
)
WITH CHECK (
  public.is_simak_admin()
  OR public.is_same_division_kadiv(user_id)
);

CREATE POLICY "attendances_delete_scoped"
ON public.attendances FOR DELETE TO authenticated
USING (
  public.is_simak_admin()
  OR public.is_same_division_kadiv(user_id)
);

-- Pengguna tidak boleh menaikkan role sendiri melalui update profil.
CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() = OLD.id AND NOT public.is_simak_admin() THEN
    NEW.role := OLD.role;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_privileges_trigger ON public.profiles;
CREATE TRIGGER guard_profile_privileges_trigger
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileges();

COMMIT;
