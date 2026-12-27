begin;
-- Uses the restricted schema and roster installed by 202612270001_kadiv_awards.sql.
create table kadiv_awards.member_rounds (
  season text primary key,
  stage text not null check(stage in ('open','closed','published')),
  settings jsonb not null,
  opened_by uuid not null,
  opened_at timestamptz default now(),
  closed_at timestamptz,
  winner uuid,
  decision text,
  published_by uuid,
  published_at timestamptz
);
create table kadiv_awards.member_people (
  season text references kadiv_awards.member_rounds,
  person uuid,
  name text not null,
  division text not null,
  kind text not null,
  metrics int[],
  primary key(season,person)
);
create table kadiv_awards.member_ballots (
  season text, candidate uuid, reviewer uuid,
  scores int[] not null, reason text, submitted_at timestamptz default now(),
  primary key(season,candidate,reviewer),
  foreign key(season,candidate) references kadiv_awards.member_people,
  foreign key(season,reviewer) references kadiv_awards.member_people,
  check(candidate<>reviewer)
);
revoke all on all tables in schema kadiv_awards from public, anon, authenticated;

-- Average reviewers within each group before combining the two groups equally.
create view kadiv_awards.member_results as
with components as (
  select p.season,p.person,p.name,p.division,p.metrics,
    p.metrics[1]*30::numeric/jsonb_array_length(r.settings->'events') attendance,
    least(1::numeric,p.metrics[2]::numeric/(r.settings->>'activityTarget')::int)*25 activity,
    least(1::numeric,p.metrics[3]::numeric/(r.settings->>'delegationTarget')::int)*15 delegation,
    b.n,b.expected,(b.n=b.expected) ready,
    (b.admin_score+b.head_score)/2 manual,
    (b.admin_contribution+b.head_contribution)/2 contribution,
    (b.admin_initiative+b.head_initiative)/2 initiative
  from kadiv_awards.member_people p join kadiv_awards.member_rounds r using(season)
  cross join lateral (
    select count(s.reviewer) n,count(*) expected,
      avg(v.total) filter(where a.kind='admin') admin_score,
      avg(v.total) filter(where a.kind='kadiv') head_score,
      avg(v.contribution) filter(where a.kind='admin') admin_contribution,
      avg(v.contribution) filter(where a.kind='kadiv') head_contribution,
      avg(v.initiative) filter(where a.kind='admin') admin_initiative,
      avg(v.initiative) filter(where a.kind='kadiv') head_initiative
    from kadiv_awards.member_people a left join kadiv_awards.member_ballots s
      on s.season=p.season and s.candidate=p.person and s.reviewer=a.person
    cross join lateral (select
      s.scores[1]+s.scores[2]+s.scores[3]+s.scores[4]+s.scores[5]+s.scores[6] total,
      s.scores[1]+s.scores[2]+s.scores[3]+s.scores[4] contribution,
      s.scores[5]+s.scores[6] initiative) v
    where a.season=p.season and (a.kind='admin' or (a.kind='kadiv' and a.division=p.division))
  ) b where p.kind='member'
), t as (
  select *,attendance+activity+delegation+manual total from components
)
select *,rank() over(partition by season order by total desc,contribution desc,initiative desc,metrics[4]) position
from t;

create function public.active_member_award(p_season text,p_action text default 'read',p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog,kadiv_awards,pg_temp
as $$
declare
  actor uuid:=auth.uid();
  root boolean:=coalesce(auth.jwt()->'app_metadata'->>'simak_role','')='superadmin';
  r member_rounds%rowtype;
  reviewer_role text;
  reviewer_division text;
  roster_row record;
  vals int[];
  candidate_id uuid;
  memo text:=btrim(coalesce(p_data->>'reason',''));
  settings jsonb:=p_data->'settings';
  sessions int;
  shortlist jsonb;
begin
  if actor is null or p_season is null or p_season !~ '^[0-9]{4}/[0-9]{4}$' then raise exception 'Sesi atau periode tidak valid.'; end if;
  if p_action in ('open','close','publish') and not root then raise exception 'Khusus Super Admin.'; end if;
  if p_action<>'read' then perform pg_advisory_xact_lock(hashtext('member_award'),hashtext(p_season)); end if;
  select * into r from member_rounds where season=p_season;
  if p_action='open' then
    if r.stage is not null then raise exception 'Putaran sudah dibuka.'; end if;
    sessions:=jsonb_array_length(settings->'events');
    if coalesce(sessions,0)<1 or sessions<>(select count(distinct value) from jsonb_array_elements_text(settings->'events'))
      or coalesce(settings->>'activityTarget','') !~ '^[1-9][0-9]{0,4}$'
      or coalesce(settings->>'delegationTarget','') !~ '^[1-9][0-9]{0,4}$'
      or (settings->>'start')::date is null or (settings->>'end')::date is null
      or (settings->>'start')::date>(settings->>'end')::date
      then raise exception 'Periksa periode, agenda dan target.'; end if;
    insert into member_rounds(season,stage,settings,opened_by) values(p_season,'open',settings,actor);
    insert into member_people(season,person,name,division,kind)
      select p_season,id,full_name,division,role from roster;
    if not exists(select from member_people where season=p_season and kind='admin') or
       not exists(select from member_people where season=p_season and kind='member')
       then raise exception 'Diperlukan anggota dan BPH aktif.'; end if;
    for roster_row in select * from member_people where season=p_season and kind='member' loop
      if (select count(*) from member_people where season=p_season and kind='kadiv' and division=roster_row.division)<>1
        then raise exception 'Periksa Kadiv untuk %.',roster_row.division; end if;
      vals:=array(select value::int from jsonb_array_elements_text(p_data->'metrics'->(roster_row.person::text)));
      if cardinality(vals)<>4 or exists(select from unnest(vals) x where x is null or x<0)
        or vals[1]+vals[4]>sessions then raise exception 'Data SIMAK tidak lengkap. Muat ulang rekap.'; end if;
      update member_people set metrics=vals where season=p_season and person=roster_row.person;
    end loop;
  elsif p_action='submit' then
    candidate_id:=(p_data->>'candidate')::uuid;
    if r.stage is distinct from 'open' or root or not exists(
      select from member_people a join member_people m using(season)
      where a.season=p_season and a.person=actor and m.person=candidate_id and m.kind='member'
      and (a.kind='admin' or (a.kind='kadiv' and a.division=m.division))
    ) then raise exception 'Penilaian tidak diizinkan.'; end if;
    vals:=array(select value::int from jsonb_array_elements_text(p_data->'scores'));
    if cardinality(vals)<>6 or exists(select from unnest(vals) x where x is null or x not between 1 and 5)
      then raise exception 'Lengkapi enam nilai 1–5.'; end if;
    if (1=any(vals) or 5=any(vals)) and length(memo)<5 then raise exception 'Sertakan alasan untuk nilai 1 atau 5.'; end if;
    if length(memo)>1000 then raise exception 'Catatan maksimal 1000 karakter.'; end if;
    insert into member_ballots(season,candidate,reviewer,scores,reason)
      values(p_season,candidate_id,actor,vals,memo) on conflict do nothing;
    if not found then raise exception 'Penilaian sudah dikirim.'; end if;
  elsif p_action='close' then
    if r.stage is distinct from 'open' or exists(select from member_results where season=p_season and not ready)
      then raise exception 'Tunggu semua nilai BPH dan Kadiv.'; end if;
    update member_rounds set stage='closed',closed_at=now() where season=p_season;
  elsif p_action='publish' then
    candidate_id:=(p_data->>'candidate')::uuid;
    if r.stage is distinct from 'closed' or not exists(select from member_results where season=p_season and person=candidate_id and position=1)
      then raise exception 'Pilih kandidat peringkat pertama.'; end if;
    if (select count(*) from member_results where season=p_season and position=1)>1 and length(memo)<5
      then raise exception 'Catat hasil musyawarah BPH.'; end if;
    update member_rounds set stage='published',winner=candidate_id,decision=memo,published_by=actor,published_at=now() where season=p_season;
  elsif p_action<>'read' then raise exception 'Aksi tidak dikenal.';
  end if;

  select * into r from member_rounds where season=p_season;
  if r.stage is null then
    if not root then return jsonb_build_object('stage','draft'); end if;
    return jsonb_build_object('stage','draft','root',true,'members',(
      select jsonb_agg(jsonb_build_object('person',u.id,'name',u.full_name,'division',u.division,'npm',coalesce(nullif(to_jsonb(p)->>'npm',''),to_jsonb(p)->>'nim')) order by u.division,u.full_name)
      from roster u join public.profiles p on u.id=p.id where u.role='member'));
  end if;
  select kind,division into reviewer_role,reviewer_division from member_people where season=p_season and person=actor;
  select jsonb_agg(jsonb_build_object('person',x.person,'name',x.name,'division',x.division,
      'submitted',exists(select from member_ballots s where s.season=p_season and s.candidate=x.person and s.reviewer=actor))
    || case when root then jsonb_build_object('received',x.n,'expected',x.expected,'ready',x.ready) else '{}'::jsonb end
    || case when root and r.stage<>'open' then jsonb_build_object('rank',x.position,'total',x.total,
      'parts',array[x.attendance,x.activity,x.delegation,x.manual],'alfa',x.metrics[4]) else '{}'::jsonb end
    order by case when r.stage<>'open' then x.position end,x.division,x.name)
    into shortlist from member_results x where x.season=p_season and
    (root or (r.stage='open' and (reviewer_role='admin' or (reviewer_role='kadiv' and reviewer_division=x.division))));
  return jsonb_build_object('stage',r.stage,'root',root,'members',shortlist,
    'activityTarget',r.settings->'activityTarget','delegationTarget',r.settings->'delegationTarget',
    'start',r.settings->'start','end',r.settings->'end','sessions',jsonb_array_length(r.settings->'events'),
    'winner',(select name||' · '||division from member_people where season=p_season and person=r.winner));
end $$;
revoke all on function public.active_member_award(text,text,jsonb) from public,anon;
grant execute on function public.active_member_award(text,text,jsonb) to authenticated;
commit;
