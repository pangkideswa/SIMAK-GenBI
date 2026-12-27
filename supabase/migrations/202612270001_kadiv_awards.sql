begin;
-- Only the authenticated RPC can read or change a ballot.
create schema kadiv_awards;
revoke all on schema kadiv_awards from public, anon, authenticated;

create table kadiv_awards.rounds (
  season text primary key,
  stage text not null check(stage in ('open','closed','published')),
  rubric jsonb not null,
  agenda uuid[] not null,
  opened_by uuid not null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  winner uuid,
  decision text,
  published_by uuid,
  published_at timestamptz
);
create table kadiv_awards.people (
  season text references kadiv_awards.rounds,
  person uuid,
  name text not null,
  division text not null,
  kind text not null,
  present int not null,
  work int[],
  primary key(season,person)
);
create unique index one_head on kadiv_awards.people(season,division) where kind='kadiv';
create table kadiv_awards.ballots (
  season text,
  candidate uuid,
  reviewer uuid,
  scores int[] not null,
  reason text,
  submitted_at timestamptz not null default now(),
  primary key(season,candidate,reviewer),
  foreign key(season,candidate) references kadiv_awards.people,
  foreign key(season,reviewer) references kadiv_awards.people,
  check(reviewer <> candidate)
);
revoke all on all tables in schema kadiv_awards from public, anon, authenticated;

create view kadiv_awards.roster as
select p.id, p.full_name, p.division, p.role
from public.profiles p join auth.users u on u.id=p.id
where coalesce(u.raw_app_meta_data->>'simak_role','') <> 'superadmin'
  and coalesce((to_jsonb(p)->>'is_activated')::boolean,true) and p.role in ('kadiv','member','admin');

-- Freeze the denominators, attendance and rubric when opening the round.
create view kadiv_awards.results as
with base as (
  select r.season,p.person,p.name,p.division,p.work,p.present,
    cardinality(r.agenda) sessions,
    array(select (x->>'weight')::numeric from jsonb_array_elements(r.rubric) x) w,
    (select count(*) from kadiv_awards.people v where v.season=p.season and v.kind='admin') admins,
    m.members,m.hits
  from kadiv_awards.rounds r join kadiv_awards.people p using(season)
  cross join lateral (
    select count(*) members,sum(v.present) hits from kadiv_awards.people v
    where v.season=p.season and v.kind='member' and v.division=p.division
  ) m where p.kind='kadiv'
), parts as (
  select b.*,
    w[1]*work[2]/work[1] + w[2]*hits/(members*sessions) +
      w[3]*work[3]/work[1] + w[4]*work[4]/work[1] performance,
    w[16]*present/sessions personal,
    a.n_admin,a.n_member,a.bph,a.team
  from base b
  cross join lateral (
    select count(*) filter(where kind='admin') n_admin,
      count(*) filter(where kind='member') n_member,
      avg(weighted) filter(where kind='admin') / 5 bph,
      avg(weighted) filter(where kind='member') / 5 team
    from (
      select v.kind,(select sum(s.scores[i]*b.w[i+case v.kind when 'admin' then 4 else 10 end])
        from generate_subscripts(s.scores,1) i) weighted
      from kadiv_awards.ballots s join kadiv_awards.people v
        on v.season=s.season and v.person=s.reviewer
      where s.season=b.season and s.candidate=b.person
    ) ratings
  ) a
), totals as (
  select *,ceil(members*0.8) minimum,
    n_member*5 >= members*4 and n_admin=admins and admins>0 and members>0 ready,
    performance+personal+bph+team total from parts
)
select *,rank() over(partition by season order by total desc,performance desc,team desc,bph desc,personal desc) position
from totals;

create function public.kadiv_award(p_season text,p_action text default 'read',p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = pg_catalog,kadiv_awards,pg_temp
as $$
declare
  actor uuid := auth.uid();
  root boolean := coalesce(auth.jwt()->'app_metadata'->>'simak_role','')='superadmin';
  r rounds%rowtype;
  voter people%rowtype;
  target people%rowtype;
  entry record;
  ids uuid[];
  vals int[];
  cnt int;
  shortlist jsonb;
  memo text := btrim(coalesce(p_data->>'reason',''));
begin
  if actor is null or p_season is null or p_season !~ '^[0-9]{4}/[0-9]{4}$' then
    raise exception 'Sesi atau periode tidak valid.';
  end if;
  if p_action in ('open','close','publish') and not root then raise exception 'Khusus Super Admin.'; end if;
  if p_action <> 'read' then
    perform pg_advisory_xact_lock(hashtext('kadiv_award'),hashtext(p_season));
  end if;
  select * into r from rounds where season=p_season;
  if p_action='open' then
    if r.stage is not null then raise exception 'Periode ini sudah dikunci.'; end if;
    if jsonb_array_length(p_data->'rubric') is distinct from 16 or
      (select sum((x->>'weight')::numeric) from jsonb_array_elements(p_data->'rubric') x) is distinct from 100 or
      exists(select from jsonb_array_elements(p_data->'rubric') x where
        coalesce(x->>'weight','') !~ '^[1-9][0-9]?$' or
        length(btrim(coalesce(x->>'label',''))) not between 3 and 100)
      then raise exception 'Isi 16 indikator dan bobot positif dengan total 100.'; end if;
    select array_agg(distinct e.id) into ids from public.events e
      where e.id in (select value::uuid from jsonb_array_elements_text(p_data->'agenda'))
        and lower(e.category)='wajib' and trim(e.title) !~* '^delegasi\y' and e.is_active=false and e.event_date<=now();
    if ids is null or cardinality(ids) is distinct from jsonb_array_length(p_data->'agenda')
      then raise exception 'Pilih agenda wajib yang telah selesai dan ditutup.'; end if;
    insert into rounds(season,stage,rubric,agenda,opened_by)
      values(p_season,'open',p_data->'rubric',ids,actor);
    insert into people(season,person,name,division,kind,present)
      select p_season,p.id,p.full_name,p.division,p.role,
        (select count(distinct a.event_id) from public.attendances a where a.user_id=p.id
          and a.event_id=any(ids) and a.verified and a.status in ('hadir','delegasi'))
      from roster p;
    if not exists(select from people where season=p_season and kind='admin') or
       not exists(select from people where season=p_season and kind='kadiv')
      then raise exception 'Diperlukan akun BPH dan Kadiv aktif.'; end if;
    for entry in select * from people where season=p_season and kind='kadiv' loop
      if not exists(select from people where season=p_season and division=entry.division and kind='member')
        then raise exception 'Belum ada anggota aktif di %.',entry.division; end if;
      vals := array(select value::int from jsonb_array_elements_text(p_data->'work'->(entry.person::text)));
      if cardinality(vals)<>4 or array_position(vals,null) is not null or vals[1]<1
        or least(vals[2],vals[3],vals[4])<0 or vals[2]>vals[1] or greatest(vals[3],vals[4])>vals[2]
        then raise exception 'Periksa target dan realisasi program kerja %.',entry.division; end if;
      update people set work=vals where season=p_season and person=entry.person;
    end loop;
  elsif p_action='submit' then
    if r.stage is distinct from 'open' or root then raise exception 'Penilaian tidak tersedia.'; end if;
    select * into voter from people where season=p_season and person=actor;
    select * into target from people where season=p_season and person=(p_data->>'candidate')::uuid and kind='kadiv';
    if voter.person is null or target.person is null or actor=target.person or
      not(voter.kind='admin' or (voter.kind='member' and voter.division=target.division))
      then raise exception 'Anda tidak berhak menilai Kadiv ini.'; end if;
    cnt := case voter.kind when 'admin' then 6 else 5 end;
    vals := array(select value::int from jsonb_array_elements_text(p_data->'scores'));
    if cardinality(vals)<>cnt or exists(select from unnest(vals) x where x is null or x not between 1 and 5)
      then raise exception 'Beri nilai 1–5 pada setiap indikator.'; end if;
    if (1=any(vals) or 5=any(vals)) and length(memo)<5 then raise exception 'Sertakan alasan untuk skor 1 atau 5.'; end if;
    if length(memo)>1000 then raise exception 'Catatan maksimal 1000 karakter.'; end if;
    insert into ballots(season,candidate,reviewer,scores,reason) values(p_season,target.person,actor,vals,memo)
      on conflict do nothing;
    if not found then raise exception 'Penilaian sudah dikirim.'; end if;
  elsif p_action='close' then
    if r.stage is distinct from 'open' or exists(select from results where season=p_season and not ready)
      then raise exception 'Setiap divisi perlu 80%% anggota dan semua penilai BPH.'; end if;
    update rounds set stage='closed',closed_at=now() where season=p_season;
  elsif p_action='publish' then
    if r.stage is distinct from 'closed' or not exists(select from results
      where season=p_season and position=1 and person=(p_data->>'candidate')::uuid)
      then raise exception 'Pemenang harus berada di peringkat pertama.'; end if;
    if (select count(*) from results where season=p_season and position=1)>1 and length(memo)<5
      then raise exception 'Catat hasil musyawarah BPH untuk nilai seri.'; end if;
    update rounds set stage='published',winner=(p_data->>'candidate')::uuid,
      decision=memo,published_at=now(),published_by=actor where season=p_season;
  elsif p_action<>'read' then raise exception 'Aksi tidak dikenal.';
  end if;

  select * into r from rounds where season=p_season;
  if r.stage is null then
    if not root then return jsonb_build_object('stage','draft'); end if;
    return jsonb_build_object('stage','draft','root',true,
      'admins',(select count(*) from roster where role='admin'),
      'heads',(select jsonb_agg(jsonb_build_object('person',p.id,'name',p.full_name,'division',p.division,
        'members',(select count(*) from roster m where m.role='member' and m.division=p.division)) order by p.division)
        from roster p where p.role='kadiv'),
      'agenda',(select jsonb_agg(jsonb_build_object('id',id,'title',title,'date',event_date) order by event_date desc)
        from public.events where lower(category)='wajib' and trim(title) !~* '^delegasi\y' and not is_active and event_date<=now()));
  end if;
  select * into voter from people where season=p_season and person=actor;
  select jsonb_agg(jsonb_build_object('person',x.person,'name',x.name,'division',x.division,
    'submitted',exists(select from ballots s where s.season=p_season and s.candidate=x.person and s.reviewer=actor))
    || case when root then jsonb_build_object('members',x.members,'minimum',x.minimum,'received',x.n_member,
        'admins',x.admins,'bphReceived',x.n_admin,'ready',x.ready) else '{}'::jsonb end
    || case when root and r.stage<>'open' then jsonb_build_object('parts',array[x.performance,x.bph,x.team,x.personal],
        'total',x.total,'rank',x.position) else '{}'::jsonb end
    order by case when r.stage<>'open' then x.position end,x.division)
    into shortlist from results x where x.season=p_season and
      (root or (r.stage='open' and (voter.kind='admin' or (voter.kind='member' and voter.division=x.division))));
  return jsonb_build_object('stage',r.stage,'root',root,'kind',voter.kind,'rubric',r.rubric,'heads',shortlist,
    'sessions',cardinality(r.agenda),'winner',(select name||' · '||division from people where season=p_season and person=r.winner));
end $$;
revoke all on function public.kadiv_award(text,text,jsonb) from public, anon;
grant execute on function public.kadiv_award(text,text,jsonb) to authenticated;
commit;
