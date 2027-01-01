BEGIN;

-- The leaderboard view runs with owner permissions. Expose only the fields
-- needed for scoring and identity. Photo access goes through the directory.
REVOKE SELECT ON public.member_evaluations FROM PUBLIC, anon, authenticated;
REVOKE SELECT (avatar_url, email) ON public.member_evaluations FROM PUBLIC, anon, authenticated;
GRANT SELECT (user_id, npm, nim, full_name, division, role, total_points,
  total_hadir, total_izin, total_alfa, attendance_percentage, predicate)
  ON public.member_evaluations TO authenticated;

-- Return a complete identity index, including deletions, but skip unchanged
-- image bytes. The digest is a cache tag only, never an authorization token.
CREATE OR REPLACE FUNCTION public.profile_photo_directory(known jsonb DEFAULT '{}'::jsonb)
RETURNS TABLE(id uuid, npm text, nim text, revision text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH viewer AS (
    SELECT auth.uid() AS uid, public.is_simak_admin() AS admin,
      EXISTS (SELECT 1 FROM public.profiles a WHERE a.id = auth.uid()
        AND a.is_activated AND a.role IN ('member','kadiv')) AS active
  ), photos AS MATERIALIZED (
    SELECT p.id, p.npm::text, p.nim::text, md5(p.avatar_url) AS revision, p.avatar_url
    FROM public.profiles p CROSS JOIN viewer v
    WHERE v.uid IS NOT NULL AND (v.admin OR p.id = v.uid OR
      (v.active AND p.is_activated AND p.role IN ('member','kadiv','admin')))
  )
  SELECT p.id, p.npm, p.nim, p.revision,
    CASE WHEN (known ->> p.id::text) = p.revision THEN NULL ELSE p.avatar_url END
  FROM photos p
$$;
REVOKE ALL ON FUNCTION public.profile_photo_directory(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_photo_directory(jsonb) TO authenticated;

COMMIT;
