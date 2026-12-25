BEGIN;

-- Login dan aktivasi NPM memakai RPC SECURITY DEFINER. Tabel profil dan
-- whitelist tidak lagi dapat dibaca langsung oleh pengguna anonim.
DROP POLICY IF EXISTS "profiles_select_policy" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_scoped" ON public.profiles;

CREATE POLICY "profiles_select_scoped"
ON public.profiles FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR public.is_simak_admin()
  OR public.is_same_division_kadiv(id)
);

DROP POLICY IF EXISTS "authorized_members_select_policy" ON public.authorized_members;
DROP POLICY IF EXISTS "authorized_members_select_scoped" ON public.authorized_members;

CREATE POLICY "authorized_members_select_scoped"
ON public.authorized_members FOR SELECT TO authenticated
USING (
  public.is_simak_admin()
  OR (
    EXISTS (
      SELECT 1
      FROM public.profiles actor
      WHERE actor.id = auth.uid()
        AND actor.role = 'kadiv'
        AND actor.division = authorized_members.division
    )
  )
);

COMMIT;
