-- Read-only. Run in Supabase SQL Editor and share only these results.
BEGIN READ ONLY;

SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles', 'authorized_members', 'events', 'attendances',
    'member_evaluations', 'event_attendance_eligibility'
  )
ORDER BY tablename, policyname;

SELECT table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
  AND table_name IN (
    'profiles', 'authorized_members', 'events', 'attendances',
    'member_evaluations', 'event_attendance_eligibility'
  )
ORDER BY table_name, grantee, privilege_type;

SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       con.conname AS constraint_name, pg_get_constraintdef(con.oid) AS definition
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
LEFT JOIN pg_catalog.pg_constraint AS con ON con.conrelid = c.oid AND con.contype IN ('p', 'u')
WHERE n.nspname = 'public'
  AND c.relname IN ('profiles', 'authorized_members', 'events', 'attendances', 'member_evaluations')
ORDER BY c.relname, con.conname;

SELECT to_regprocedure('public.submit_attendance(text,double precision,double precision)') AS attendance_rpc;

COMMIT;
